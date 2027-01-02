// 声音：台词是 HachiMic 配的（voice/*.m4a），啵、弹簧、小碎步是现场合成的
const LINES = ['done_a', 'done_b', 'long_a', 'hang_a', 'pop_a', 'pop_b', 'panic_a', 'hug_a', 'wake_a', 'poke_a'];
const WAIT = { line: 1000, blip: 250 };          // 正常休眠后的唤醒宽限，毫秒
const STALL = 150, MOST = 3;
const FUSS = { gap: 12, own: 40 };
const bufs = {}, said = {}, last = {};
const effects = new Set(), tails = new Set();
let ctx, out, on = true, voice = null, nextAt = 0;
let pending = [], wakeAt = null, resuming = false, napTimer, normalSleep = true;
let timer, clock, clockAt, frozenAt;
// One entry per eligible source, true if its own duration allows the long line.
const hasLong = report => [...report.values()].some(Boolean);
const audible = () => on && !globalThis.document?.hidden;

function cancel(interactionsOnly = false) {
  pending = interactionsOnly ? pending.filter(item => item.report) : [];
  for (const tail of tails) clearTimeout(tail);
  tails.clear();
  for (const node of effects) node.stop();
  effects.clear();
  if (voice && !(interactionsOnly && voice.report)) {
    voice.node.stop();
    voice = null;
  }
  if (!pending.length && !voice) {
    clearTimeout(timer);
    timer = null;
  }
}

// 不靠下一次拖动检查卡顿。仅在等待或播放时检查，空闲时不轮询。
function watch(delay) {
  clearTimeout(timer);
  timer = setTimeout(check, delay);
}
function check() {
  timer = null;
  if (!audible()) return cancel();
  const time = ctx.currentTime, wall = performance.now();
  if (ctx.state === 'running') {
    if (time !== clock) {
      clock = time;
      clockAt = wall;
    } else if (wall - clockAt >= STALL) {
      frozenAt = time;
      cancel();
      return;
    }
  }
  // running 和 resume() 成功都不保证声卡在走。每个新声音至少等到下一次音频时钟跳动。
  const requests = pending;
  pending = [];
  for (const item of requests) {
    if (wall >= item.until) continue;
    if (ctx.state === 'running' && time > item.clock) item.play();
    else pending.push(item);
  }
  if (pending.length) watch(8);
  else if (voice || effects.size) watch(40);
}

function request(kind, play, report = false) {
  const wall = performance.now(), time = ctx.currentTime;
  const sleeping = ctx.state !== 'running';
  if (sleeping) {
    if (!normalSleep) return false;
    wakeAt ??= wall;
  } else if (time === frozenAt) return false;
  // 一次唤醒只有一个固定时限。连拖再久也不能把旧声音的有效期续到恢复时。
  const until = sleeping ? wakeAt + WAIT[kind] : wall + STALL;
  if (wall >= until) return false;
  pending = pending.filter(item => wall < item.until);
  if (kind === 'blip') {
    if (pending.filter(item => item.kind === kind).length >= (sleeping ? 1 : MOST)) return false;
  } else {
    pending = pending.filter(item => item.kind !== 'line');
  }
  if (timer == null) {
    clock = time;
    clockAt = wall;
  }
  pending.push({ kind, clock: time, until, play, report });
  if (pending.length === 1) watch(8);
  return true;
}

function stateChanged() {
  if (ctx.state !== 'running') {
    cancel();
    return;
  }
  resuming = false;
  normalSleep = false;
  wakeAt = null;
  clockAt = performance.now();
  if (pending.length) watch(8);
}
function nap() {
  clearTimeout(napTimer);
  napTimer = setTimeout(() => {
    if (voice || pending.length) return nap();
    if (ctx.state === 'running') {
      normalSleep = true;
      ctx.suspend().catch(() => { normalSleep = false; });
    }
  }, 3000);
}
function ready(gesture = false) {
  if (!ctx) {
    ctx = new AudioContext();
    normalSleep = ctx.state === 'suspended';
    out = ctx.createGain();
    out.gain.value = .7;
    out.connect(ctx.destination);
    ctx.onstatechange = stateChanged;
    for (const name of LINES) {
      fetch(`voice/${name}.m4a`)
        .then(response => response.ok ? response.arrayBuffer() : Promise.reject(name))
        .then(data => ctx.decodeAudioData(data))
        .then(buffer => { bufs[name] = buffer; })
        .catch(() => console.warn('缺台词', name));
    }
  }
  // 浏览器可能等用户第一次按下才允许唤醒，不能每帧都挂一个 resume 回调。
  if (ctx.state !== 'running' && (!resuming || gesture)) {
    resuming = true;
    ctx.resume().then(() => { resuming = false; }, () => { resuming = false; });
  }
  nap();
}

function tone(f0, f1, dur, vol, type) {
  if (effects.size >= MOST) return false;
  const time = ctx.currentTime, node = ctx.createOscillator(), gain = ctx.createGain();
  node.type = type;
  node.frequency.setValueAtTime(f0, time);
  node.frequency.exponentialRampToValueAtTime(f1, time + dur);
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(vol, time + .008);
  gain.gain.exponentialRampToValueAtTime(.001, time + dur);
  node.connect(gain).connect(out);
  effects.add(node);
  node.onended = () => effects.delete(node);
  node.start(time);
  node.stop(time + dur + .02);
  return true;
}

export const sound = {
  init() { ready(true); },
  set on(value) { on = value; if (!on) cancel(); },
  get on() { return on; },
  get state() { return ctx?.state; },
  get loaded() { return Object.keys(bufs).length; },
  cancelInteraction() { cancel(true); },
  cancelReports(who) {
    function withdrawn(item) {
      if (!item.report) return false;
      if (!who) return true;
      item.report.delete(who);
      return !item.report.size || (item.long && !hasLong(item.report));
    }
    pending = pending.filter(item => !withdrawn(item));
    if (voice && withdrawn(voice)) {
      voice.node.stop();
      voice = null;
    }
  },
  silence() { cancel(); },

  // 返回是否接受请求。只有时钟前进、音源启动后才记冷却，或通知报信方。
  say(names, { gap = 6, force = false, own = 0 } = {}, onStart) {
    if (!audible()) return false;
    const wall = performance.now(), key = String(names);
    if (!force && (voice || pending.some(item => item.kind === 'line' && wall < item.until) ||
        wall / 1000 < Math.max(nextAt, said[key] ?? 0))) return false;
    ready();
    const alternate = own && Array.isArray(names) && names.length > 1;
    const choices = [].concat(names).filter(name => bufs[name] && (!alternate || name !== last[key]));
    if (!choices.length) return false;
    const selected = choices[Math.floor(Math.random() * choices.length)];
    const report = onStart?.sources;
    return request('line', () => {
      // A revocation may have changed the surviving duration while audio was waking.
      let name = selected;
      if (report && selected === 'long_a' && !hasLong(report)) {
        const normal = ['done_a', 'done_b'].filter(id => bufs[id]);
        if (!normal.length) return;
        name = normal[Math.floor(Math.random() * normal.length)];
      }
      if (voice) voice.node.stop();
      const node = ctx.createBufferSource();
      node.buffer = bufs[name];
      node.connect(out);
      node.onended = () => { if (voice?.node === node) voice = null; };
      node.start();
      voice = { node, report, long: name === 'long_a' };
      const start = performance.now() / 1000;
      if (alternate) last[key] = name;
      nextAt = start + node.buffer.duration + gap;
      if (own) said[key] = start + own;
      onStart?.();
    }, report);
  },
  blip(f0, f1, dur = .12, vol = .16, type = 'sine') {
    if (!audible()) return;
    ready();
    request('blip', () => tone(f0, f1, dur, vol, type));
  },
  pop() { this.blip(260, 980, .11, .2); },
  hop() { this.blip(330, 470, .07, .05); },
  boing() {
    if (!audible()) return;
    ready();
    request('blip', () => {
      if (!tone(720, 170, .28, .16, 'triangle')) return;
      const start = ctx.currentTime, due = performance.now() + 150;
      const tail = setTimeout(() => {
        tails.delete(tail);
        if (ctx.state === 'running' && ctx.currentTime > start && performance.now() < due + STALL) {
          this.blip(190, 330, .16, .1, 'triangle');
        }
      }, 150);
      tails.add(tail);
    });
  },
  zip() { this.blip(300, 1500, .38, .1, 'triangle'); },
  lifted() { return this.say(['pop_a', 'pop_b'], FUSS); },
  pulled() { return this.say('panic_a', FUSS); },
  poked() { return this.say('poke_a', { gap: 12 }); },
};

// Brain 的同步返回值表示已经开口。等音频真启动再计时，快进演示不占真实报信的冷却。
export function createSpeakingBrain(Brain, bubble, removeReports) {
  class SpeakingBrain extends Brain {
    tell(message, tail) {
      this.onReportStart = message.demo ? null : () => { this.voiceAt = this.t; };
      if (this.onReportStart) {
        const eligible = (message.parts ?? [message]).filter(part => this.canSpeak(part.dur));
        this.onReportStart.sources = new Map(eligible.map(part => [part.who, this.longLine(part.dur)]));
      }
      try { super.tell(message, tail); }
      finally { this.onReportStart = null; }
    }
  }
  const brain = new SpeakingBrain({
    say(names, options) {
      sound.say(names, options, brain.onReportStart);
      return false;
    },
    bubble,
    cancelReports(who) {
      sound.cancelReports(who);
      removeReports?.(who);
    },
  });
  return brain;
}
