let renderer;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function svgUri(svg) {
  let encoded = '';
  for (let index = 0; index < svg.length; index += 3) {
    const first = svg.charCodeAt(index);
    const hasSecond = index + 1 < svg.length;
    const hasThird = index + 2 < svg.length;
    const second = hasSecond ? svg.charCodeAt(index + 1) : 0;
    const third = hasThird ? svg.charCodeAt(index + 2) : 0;
    encoded += alphabet[first >> 2] + alphabet[((first & 3) << 4) | (second >> 4)] +
      (hasSecond ? alphabet[((second & 15) << 2) | (third >> 6)] : '=') + (hasThird ? alphabet[third & 63] : '=');
  }
  return 'data:image/svg+xml;base64,' + encoded;
}

export function loadDesktopMarkdownMath() {
  if (!renderer) {
    renderer = import('./math/MathVector.js').then(({ nativeVector }) => (tex, display, color) => {
      const picture = nativeVector(tex, display, color);
      return picture === undefined ? undefined : { ...picture, uri: svgUri(picture.svg) };
    }).catch(error => {
      renderer = undefined;
      throw error;
    });
  }
  return renderer;
}
