import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { HachiPetHolder } from './HachiPetHolder';

const DOMAIN: number = 0xD004;
const TAG: string = 'hachipet-poc';
const HOST_PREFIX: string = 'https://hachipet.local/';

/**
 * pet.js 用 `window.chrome?.webview` / `window.webkit.messageHandlers.pet` 判断是否在外壳里；
 * 检测不到会给 body 加 preview 类（浅蓝粉渐变背景，桌宠不透明）。
 * 这里注入一个 host stub：让 pet.js 认为有外壳（不加 preview 类），
 * 并把 postMessage 的消息转发给 ArkTS 侧注册的 dshPetHost 代理（JSON 字符串）。
 */
const HOST_STUB: string = '(function(){try{'
  + 'window.chrome=window.chrome||{};'
  + 'window.chrome.webview=window.chrome.webview||{postMessage:function(m){'
  + 'window.__hachipetPost=m;'
  + 'try{if(window.dshPetHost)window.dshPetHost.postMessage(JSON.stringify(m));}catch(e){}'
  + '}};'
  + '}catch(e){window.__hachipetStubErr=String(e);}})();';

interface HostMsg {
  type?: string;
  rects?: number[][];
  pointer?: boolean;
  every?: number;
  muted?: boolean;
  toy?: boolean;
  asleep?: boolean;
  grow?: string;
  skin?: string;
  size?: number;
  long?: boolean;
  follow?: boolean;
}

class PetHostBridge {
  handler: (msg: string) => void = (): void => {};
  postMessage(msg: string): void {
    this.handler(msg);
  }
}

function mimeOf(path: string): string {
  if (path.endsWith('.html')) {
    return 'text/html';
  }
  if (path.endsWith('.js')) {
    return 'text/javascript';
  }
  if (path.endsWith('.json')) {
    return 'application/json';
  }
  if (path.endsWith('.png')) {
    return 'image/png';
  }
  if (path.endsWith('.webp')) {
    return 'image/webp';
  }
  if (path.endsWith('.m4a')) {
    return 'audio/mp4';
  }
  if (path.endsWith('.bin')) {
    return 'application/octet-stream';
  }
  return 'application/octet-stream';
}

/**
 * HachiPet 桌宠渲染 POC 页：由 EntryAbility 创建的透明子窗 setUIContent 加载
 * （窗口透明/无装饰/不可获焦由 EntryAbility 设在子窗上，避免主窗失焦白底）。
 * 虚拟域名 https://hachipet.local/ + onInterceptRequest 映射 rawfile/hachipet。
 * 桥接（参考 HachiPet BRIDGE.md）：hit→主窗跟随+可触区；want→pointer；menu→右键菜单；state→菜单状态。
 * 拖拽：页面 onTouch/onMouse 记录指针位移，移动子窗（HachiPetHolder.sub）。
 */
@Entry
@Component
struct HachiPetTest {
  controller: webview.WebviewController = new webview.WebviewController();
  private bridge: PetHostBridge = new PetHostBridge();
  private dragActive: boolean = false;
  private dragStartX: number = 0;
  private dragStartY: number = 0;
  private dragWinLeft: number = 0;
  private dragWinTop: number = 0;
  private pointerWanted: boolean = false;
  private pointerAt: number = 0;
  private mouseWinX: number = 0;
  private mouseWinY: number = 0;
  private lastHitRects: number[][] = [];
  private touchAreaUnsupported: boolean = false;
  @State menuOn: boolean = false;
  @State menuX: number = 8;
  @State menuY: number = 8;
  @State stMuted: boolean = false;
  @State stToy: boolean = false;
  @State stGrow: string = 'little';
  @State stSkin: string = 'anime';
  @State stSize: number = 1;
  @State stLong: boolean = true;

  aboutToAppear(): void {
    this.bridge.handler = (msg: string): void => {
      this.onHostMessage(msg);
    };
  }

  private evalJs(code: string): void {
    try {
      this.controller.runJavaScript(code).catch((_e: BusinessError): void => {});
    } catch (e) { /* ignore */ }
  }

  private onHostMessage(msg: string): void {
    try {
      const m: HostMsg = JSON.parse(msg) as HostMsg;
      if (m.type === 'hit') {
        this.onHit(m);
      } else if (m.type === 'menu') {
        this.openMenu();
      } else if (m.type === 'want') {
        this.pointerWanted = m.pointer === true;
      } else if (m.type === 'state') {
        this.onState(m);
      }
    } catch (e) { /* ignore */ }
  }

  private onHit(m: HostMsg): void {
    if (m.rects === undefined || m.rects.length === 0) {
      return;
    }
    this.lastHitRects = m.rects;
    let minX: number = Infinity;
    let minY: number = Infinity;
    let maxX: number = -Infinity;
    let maxY: number = -Infinity;
    for (let i = 0; i < m.rects.length; i++) {
      const r: number[] = m.rects[i];
      minX = Math.min(minX, r[0]);
      minY = Math.min(minY, r[1]);
      maxX = Math.max(maxX, r[0] + r[2]);
      maxY = Math.max(maxY, r[1] + r[3]);
    }
    HachiPetHolder.lastCx = (minX + maxX) / 2;
    HachiPetHolder.lastCy = (minY + maxY) / 2;
    HachiPetHolder.placeHost();
    this.applyTouchableAreas();
  }

  private onState(m: HostMsg): void {
    this.stMuted = m.muted === true;
    this.stToy = m.toy === true;
    if (m.grow !== undefined) {
      this.stGrow = m.grow;
    }
    if (m.skin !== undefined) {
      this.stSkin = m.skin;
    }
    if (m.size !== undefined) {
      this.stSize = m.size;
    }
    if (m.long !== undefined) {
      this.stLong = m.long;
    }
  }

  /** 按 hit 矩形下发可触区域：宠物之外点击穿透到桌面（缺权限 201/801 时降级整窗可触）。 */
  private applyTouchableAreas(): void {
    if (this.touchAreaUnsupported) {
      return;
    }
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub === undefined || this.lastHitRects.length === 0) {
      return;
    }
    const pad: number = 4;
    const rects: window.Rect[] = [];
    for (let i = 0; i < this.lastHitRects.length; i++) {
      const r: number[] = this.lastHitRects[i];
      const l: number = Math.round(vp2px(r[0])) - pad;
      const t: number = Math.round(vp2px(r[1])) - pad;
      const w: number = Math.round(vp2px(r[2])) + pad * 2;
      const h: number = Math.round(vp2px(r[3])) + pad * 2;
      rects.push({ left: l, top: t, width: w, height: h });
    }
    try {
      sub.setTouchableAreas(rects).catch((e: BusinessError): void => {
        hilog.info(DOMAIN, TAG, 'setTouchableAreas rejected: %{public}d', e.code);
        if (e.code === 201 || e.code === 801) {
          this.touchAreaUnsupported = true;
        }
      });
    } catch (e) {
      this.touchAreaUnsupported = true;
    }
  }

  private openMenu(): void {
    let w: number = 560;
    let h: number = 352;
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub !== undefined) {
      try {
        const r: window.Rect = sub.getWindowProperties().windowRect;
        w = Math.round(px2vp(r.width));
        h = Math.round(px2vp(r.height));
      } catch (e) { /* ignore */ }
    }
    const mw: number = 230;
    const mh: number = 195;
    this.menuX = Math.max(4, Math.min(w - mw - 4, Math.round(this.mouseWinX)));
    this.menuY = Math.max(4, Math.min(h - mh - 4, Math.round(this.mouseWinY)));
    this.menuOn = true;
  }

  private deliverPointer(displayX: number, displayY: number): void {
    if (!this.pointerWanted) {
      return;
    }
    const now: number = Date.now();
    if (now - this.pointerAt < 60) {
      return;
    }
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub === undefined) {
      return;
    }
    try {
      const r: window.Rect = sub.getWindowProperties().windowRect;
      const x: number = Math.round(displayX - px2vp(r.left));
      const y: number = Math.round(displayY - px2vp(r.top));
      this.pointerAt = now;
      this.evalJs('window.PET&&window.PET.pointer(' + x + ',' + y + ')');
    } catch (e) { /* ignore */ }
  }

  private docScripts(): ScriptItem[] {
    const item: ScriptItem = { script: HOST_STUB, scriptRules: ['*'] };
    return [item];
  }

  private beginDrag(dx: number, dy: number): void {
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub === undefined) {
      return;
    }
    try {
      const r: window.Rect = sub.getWindowProperties().windowRect;
      this.dragStartX = dx;
      this.dragStartY = dy;
      this.dragWinLeft = r.left;
      this.dragWinTop = r.top;
      this.mouseWinX = dx - px2vp(r.left);
      this.mouseWinY = dy - px2vp(r.top);
      this.dragActive = true;
    } catch (e) {
      this.dragActive = false;
    }
  }

  private moveDrag(dx: number, dy: number): void {
    if (!this.dragActive) {
      return;
    }
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub === undefined) {
      this.dragActive = false;
      return;
    }
    const x: number = this.dragWinLeft + Math.round(vp2px(dx - this.dragStartX));
    const y: number = this.dragWinTop + Math.round(vp2px(dy - this.dragStartY));
    sub.moveWindowTo(x, y).catch((_e: BusinessError): void => {});
    HachiPetHolder.placeHostAt(x, y);
  }

  private endDrag(): void {
    if (!this.dragActive) {
      return;
    }
    this.dragActive = false;
    setTimeout((): void => {
      this.applyTouchableAreas();
    }, 150);
  }

  @Builder
  Btn(label: string, active: boolean, code: string) {
    Text(label)
      .fontSize(12)
      .fontColor(active ? '#FFFFFF' : '#4B3A8C')
      .backgroundColor(active ? '#6C5CE7' : '#F2EEFF')
      .borderRadius(6)
      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .onClick((): void => {
        this.menuOn = false;
        this.evalJs(code);
      })
  }

  @Builder
  MenuPanel() {
    Column({ space: 5 }) {
      Row({ space: 4 }) {
        this.Btn('原版', this.stSkin === 'anime', "window.PET&&window.PET.skin('anime')")
        this.Btn('糖猫', this.stSkin === 'tang', "window.PET&&window.PET.skin('tang')")
        this.Btn('人形', this.stSkin === 'human', "window.PET&&window.PET.skin('human')")
      }
      Row({ space: 4 }) {
        this.Btn('小', this.stSize === 0.75, 'window.PET&&window.PET.setSize(0.75)')
        this.Btn('中', this.stSize === 1, 'window.PET&&window.PET.setSize(1)')
        this.Btn('大', this.stSize === 1.4, 'window.PET&&window.PET.setSize(1.4)')
      }
      if (this.stLong) {
        Row({ space: 4 }) {
          this.Btn('不变长', this.stGrow === 'none', "window.PET&&window.PET.grow('none')")
          this.Btn('小长', this.stGrow === 'little', "window.PET&&window.PET.grow('little')")
          this.Btn('放开', this.stGrow === 'free', "window.PET&&window.PET.grow('free')")
        }
      }
      Row({ space: 4 }) {
        this.Btn('动作', false, 'window.PET&&window.PET.act()')
        this.Btn('演示', false, 'window.PET&&window.PET.demo()')
        this.Btn('回墙边', false, 'window.PET&&window.PET.home()')
      }
      Row({ space: 4 }) {
        this.Btn(this.stMuted ? '开声' : '静音', this.stMuted,
          'window.PET&&window.PET.mute(' + (!this.stMuted) + ')')
        this.Btn(this.stToy ? '收玩具' : '玩具', this.stToy,
          'window.PET&&window.PET.toy(' + (!this.stToy) + ')')
      }
    }
    .padding(8)
    .backgroundColor('#FFFFFF')
    .borderRadius(10)
    .border({ width: 1, color: '#E0D8F5' })
    .shadow({ radius: 12, color: '#40000000', offsetX: 0, offsetY: 4 })
    .width(230)
    .position({ x: this.menuX, y: this.menuY })
  }

  build() {
    Stack() {
      Web({ src: 'https://hachipet.local/index.html', controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .javaScriptOnDocumentStart(this.docScripts())
        .javaScriptProxy({
          object: this.bridge,
          name: 'dshPetHost',
          methodList: ['postMessage'],
          controller: this.controller
        })
        .backgroundColor(Color.Transparent)
        .width('100%')
        .height('100%')
        .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null => {
          if (event === null || event === undefined) {
            return null;
          }
          const url: string = event.request.getRequestUrl();
          if (!url.startsWith(HOST_PREFIX)) {
            return null;
          }
          const path: string = url.substring(HOST_PREFIX.length);
          if (path === 'favicon.ico') {
            const miss: WebResourceResponse = new WebResourceResponse();
            miss.setResponseCode(404);
            miss.setReasonMessage('Not Found');
            miss.setResponseIsReady(true);
            return miss;
          }
          try {
            const bytes: Uint8Array = getContext(this).resourceManager.getRawFileContentSync('hachipet/' + path);
            const data: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            const resp: WebResourceResponse = new WebResourceResponse();
            resp.setResponseData(data);
            resp.setResponseMimeType(mimeOf(path));
            resp.setResponseEncoding('utf-8');
            resp.setResponseCode(200);
            resp.setReasonMessage('OK');
            resp.setResponseIsReady(true);
            return resp;
          } catch (e) {
            const err = e as Error;
            hilog.warn(DOMAIN, TAG, 'rawfile miss %{public}s: %{public}s', path, err.message);
            return null;
          }
        })
        .onTouch((event: TouchEvent): void => {
          if (event.touches.length === 0) {
            return;
          }
          const t: TouchObject = event.touches[0];
          if (event.type === TouchType.Down) {
            this.beginDrag(t.displayX, t.displayY);
          } else if (event.type === TouchType.Move) {
            this.moveDrag(t.displayX, t.displayY);
            this.deliverPointer(t.displayX, t.displayY);
          } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
            this.endDrag();
          }
        })
        .onMouse((event: MouseEvent): void => {
          if (event.action === MouseAction.Press) {
            this.mouseWinX = event.windowX;
            this.mouseWinY = event.windowY;
            if (event.button !== MouseButton.Right) {
              this.beginDrag(event.displayX, event.displayY);
            }
          } else if (event.action === MouseAction.Move) {
            this.mouseWinX = event.windowX;
            this.mouseWinY = event.windowY;
            this.moveDrag(event.displayX, event.displayY);
            this.deliverPointer(event.displayX, event.displayY);
          } else if (event.action === MouseAction.Release) {
            this.endDrag();
          }
        })
      if (this.menuOn) {
        Row()
          .width('100%')
          .height('100%')
          .onClick((): void => {
            this.menuOn = false;
          })
      }
      if (this.menuOn) {
        this.MenuPanel()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
