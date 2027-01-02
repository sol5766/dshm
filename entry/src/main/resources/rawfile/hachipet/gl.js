// 极简 WebGL2：带 alpha 的贴图三角形，坐标单位是屏幕点（pt），y 向下
const VS = `#version 300 es
in vec2 p; in vec2 t; uniform vec4 box; out vec2 uv;
void main(){ uv=t; vec2 q=(p-box.xy)/box.zw*2.-1.; gl_Position=vec4(q.x,-q.y,0,1); }`;
const FS = `#version 300 es
precision mediump float; in vec2 uv; uniform sampler2D s; uniform float a; out vec4 o;
void main(){ o=texture(s,uv,-.4)*a; }`;

export class GL {
  constructor(canvas) {
    this.c = canvas;
    const g = this.g = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
    const pr = this.pr = g.createProgram();
    for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) {
      const sh = g.createShader(k); g.shaderSource(sh, s); g.compileShader(sh);
      if (!g.getShaderParameter(sh, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(sh));
      g.attachShader(pr, sh);
    }
    g.linkProgram(pr); g.useProgram(pr);
    this.uBox = g.getUniformLocation(pr, 'box'); this.uA = g.getUniformLocation(pr, 'a');
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    for (const [n, o] of [['p', 0], ['t', 8]]) {
      const l = g.getAttribLocation(pr, n);
      g.enableVertexAttribArray(l); g.vertexAttribPointer(l, 2, g.FLOAT, false, 16, o);
    }
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  }

  texture(src) {
    const g = this.g, t = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    return t;
  }

  // 往同一张贴图里换一张图（跳舞时一秒换二十几次，不另开新的）
  refill(t, src) { if (!t) return this.texture(src); const g = this.g; g.bindTexture(g.TEXTURE_2D, t); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src); g.generateMipmap(g.TEXTURE_2D); return t; }

  // 画布只盖住需要的那一块：坐着时是小框，省电
  begin(x, y, w, h, dpr) {
    const g = this.g, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.c.width !== W || this.c.height !== H) {
      this.c.width = W; this.c.height = H;
      this.c.style.width = w + 'px'; this.c.style.height = h + 'px';
    }
    this.c.style.transform = `translate(${x}px,${y}px)`;
    g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    g.uniform4f(this.uBox, x, y, w, h);
  }

  // rows: 每行若干个 [x,y,u,v]，相邻两行之间铺三角形
  mesh(tex, rows, alpha = 1) {
    const g = this.g, n = rows[0].length - 1, need = (rows.length - 1) * n * 24;
    if (!this.buf || this.buf.length < need) this.buf = new Float32Array(need * 2);
    const o = this.buf; let k = 0;
    const put = p => { o[k++] = p[0]; o[k++] = p[1]; o[k++] = p[2]; o[k++] = p[3]; };
    for (let i = 0; i + 1 < rows.length; i++) {
      const A = rows[i], B = rows[i + 1];
      for (let j = 0; j < n; j++) { put(A[j]); put(A[j + 1]); put(B[j]); put(B[j]); put(A[j + 1]); put(B[j + 1]); }
    }
    g.bindTexture(g.TEXTURE_2D, tex); g.uniform1f(this.uA, alpha);
    g.bufferData(g.ARRAY_BUFFER, o.subarray(0, k), g.STREAM_DRAW);
    g.drawArrays(g.TRIANGLES, 0, k / 4);
  }
}
