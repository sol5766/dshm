// Injected into the upstream conversation InputBar at core assembly time. Both
// gestures use the original SubmitMachine, including its in-flight draft lock.
function dshmBusySubmitButtons(jsx, buttonClass, t, keepFocus, keyboard, preferred, onPrimary) {
  return [preferred === 'queue' ? 'steer' : 'queue', preferred].map(mode => {
    const primary = mode === preferred;
    const label = t('input.send.' + mode);
    return jsx('button', {
      type: 'button',
      className: buttonClass,
      'aria-label': label,
      'data-dshm-submit-mode': mode,
      title: label,
      style: {
        width: 'auto', maxWidth: 'min(30cqw, 9em)', padding: '0 10px', fontSize: '12px',
        whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', display: 'block',
        ...primary ? {} : { background: 'var(--dsw-specific-selector)', color: 'var(--dsw-alias-label-primary)' },
      },
      onMouseDown: keepFocus,
      onClick: primary ? onPrimary : () => keyboard.submit(mode, 'click'),
      children: t('settings.enter.' + mode),
    }, mode);
  });
}

const newButtons = 'function dshmBusySubmitButtons(';
const inputBar = 'const InputBar=(0,react.memo)(function InputBar(';
const primary = '(primaryStops?cancelDenied:sendDenied)?null:(0,react_jsx_runtime.jsx)';
const placeholder = 'canSteerQueue?t(`placeholder.steerQueue`):planActive?';
const draft = 'const sendDenied=promptDenied&&!primaryResumesQueue;';
const edits = [
  [inputBar, dshmBusySubmitButtons.toString() + '\n' + inputBar],
  [draft, draft + 'const dshmBusy=running&&steeringAvailable&&sessionId!==void 0&&subagent===null&&!disabled&&!machineBusy&&!promptDenied&&!uploadsPending&&!activity;'
    + 'const dshmChoices=dshmBusy&&plainMessageDraft&&!primaryDisabled&&!primaryStops;'],
  [primary, '(primaryStops?cancelDenied:sendDenied)?null:dshmChoices?'
    + 'dshmBusySubmitButtons(react_jsx_runtime.jsx,InputBar_module_css_default.primary,t,keepFocus,keyboard,primarySubmitMode,onPrimary):'
    + '(0,react_jsx_runtime.jsx)'],
  ['"placeholder.default":`发消息或创建任务,', '"placeholder.steering":`继续输入，插话调整当前任务或排队稍后执行`,"placeholder.default":`发消息或创建任务,'],
  ['"placeholder.default":`Message or run a task,', '"placeholder.steering":`Type to steer this task or queue a message for later`,"placeholder.default":`Message or run a task,'],
  [placeholder, 'canSteerQueue?t(`placeholder.steerQueue`):dshmBusy&&!planActive?t(`placeholder.steering`):planActive?'],
];

export function webSteeringSource(source) {
  const patched = source.includes(newButtons);
  for (const [before, after] of edits) {
    if (source.split(patched ? after : before).length !== 2) {
      throw new Error('Unexpected web steering anchor: ' + before.slice(0, 80));
    }
    if (!patched) source = source.replace(before, () => after);
  }
  return source;
}
