// Execute OcrService with asynchronous Image Kit doubles (Node 24 in CI).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const text = readFileSync('platform/src/main/ets/system/OcrService.ets', 'utf8');
const code = stripTypeScriptTypes(text.slice(text.indexOf('export class')).replace('export ', ''));
for (const failure of ['cancel', 'source', 'decode', 'recognize', 'pixelRelease', 'sourceRelease', 'none']) {
  const calls = [];
  function step(name) {
    calls.push(name);
    if (failure === name) throw new Error(name);
  }
  const release = name => async () => {
    await new Promise(resolve => setImmediate(resolve));
    step(name);
  };
  const service = vm.runInNewContext(code + '\nOcrService', {
    photoAccessHelper: {
      PhotoViewPicker: class { async select() { return { photoUris: failure === 'cancel' ? [] : ['photo'] }; } },
      PhotoViewMIMETypes: { IMAGE_TYPE: 1 },
    },
    fs: { OpenMode: { READ_ONLY: 0 }, openSync() { step('open'); return { fd: 1 }; }, closeSync() { step('close'); } },
    image: { createImageSource() {
      step('source');
      return {
        async createPixelMap() { step('decode'); return { release: release('pixelRelease') }; },
        release: release('sourceRelease'),
      };
    } },
    textRecognition: { async recognizeText() { step('recognize'); return { value: '文字' }; } },
  });
  const result = service.pickAndRecognize();
  if (['source', 'decode', 'recognize'].includes(failure)) {
    await assert.rejects(result, new RegExp(failure));
  } else {
    assert.equal(await result, failure === 'cancel' ? '' : '文字');
  }
  const expected = {
    cancel: [],
    source: ['open', 'source', 'close'],
    decode: ['open', 'source', 'decode', 'sourceRelease', 'close'],
  };
  assert.deepEqual(calls, expected[failure] ??
    ['open', 'source', 'decode', 'recognize', 'pixelRelease', 'sourceRelease', 'close'], failure);
}
console.log('PASS OCR cancellation, partial acquisition, recognition and cleanup ordering');
