// Pending-pane option-row hairline contract.
// WebUI reference: dsh-client-ui-user-questions/src/client/QuestionComposer.module.css
// (option border: 0.5px solid transparent, coloured on select/hover).
// This gate pins the native PendingPane option rows to 0.5 (DESKTOP_HAIRLINE_BORDER)
// + border-l2 (unselected) / brand (selected), and forbids the old 1px Border.HAIRLINE.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const URL_PENDING = new URL('../entry/src/main/ets/view/PendingPane.ets', import.meta.url);

function check(text) {
  const start = text.indexOf('singleChoiceRow(item:');
  assert.ok(start > 0, 'missing singleChoiceRow builder');
  const end = text.indexOf('\n  }', start);
  assert.ok(end > start, 'unterminated singleChoiceRow');
  const row = text.slice(start, end);
  assert.ok(/\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)/.test(row),
    'option row must use 0.5 DESKTOP_HAIRLINE_BORDER');
  assert.ok(/\$r\('app\.color\.desktop_hairline_l2'\)/.test(row),
    'unselected option border must use desktop_hairline_l2 (border-l2)');
  assert.ok(/\$r\('sys\.color\.brand'\)/.test(row),
    'selected option border must use sys.color.brand');
  assert.ok(!/\bBorder\.HAIRLINE\b/.test(text),
    'PendingPane must not use Border.HAIRLINE (=1px)');
  assert.ok(/from '\.\.\/desktop\/DesktopSurfaceTokens'/.test(text),
    'must import DESKTOP_HAIRLINE_BORDER from ../desktop/DesktopSurfaceTokens');
}

const source = readFileSync(URL_PENDING, 'utf8');
check(source);

if (process.argv.includes('--self-test')) {
  for (const [before, after, expected] of [
    ['.borderWidth(DESKTOP_HAIRLINE_BORDER)', '.borderWidth(1)', /DESKTOP_HAIRLINE_BORDER/],
    ["$r('app.color.desktop_hairline_l2')", "$r('sys.color.comp_divider')", /desktop_hairline_l2/],
    ['.borderWidth(DESKTOP_HAIRLINE_BORDER)', '.borderWidth(Border.HAIRLINE)',
      /DESKTOP_HAIRLINE_BORDER|Border\.HAIRLINE/],
  ]) {
    const changed = source.replace(before, after);
    assert.notEqual(changed, source, 'missing mutation anchor ' + before);
    assert.throws(() => check(changed), expected);
  }
}

console.log('Pending option hairline contract passed.');
