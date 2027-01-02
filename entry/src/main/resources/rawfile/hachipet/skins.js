export const SKINS = ['anime', 'tang', 'human'];  // 原版 / 糖猫 / 人形
const image = (skin, n) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`缺图 ${skin}/${n}`)); i.src = `art/${skin}/${n}.png`; });

// 全部加载好再一起换上，中途不会露出半套；cfg.tex 是贴图表
export async function loadSkin(gl, skin) {
  if (!SKINS.includes(skin)) skin = SKINS[0];
  const cfg = await (await fetch(`art/${skin}/art.json`)).json(), imgs = await Promise.all(cfg.images.map(n => image(skin, n)));
  return { ...cfg, skin, tex: Object.fromEntries(cfg.images.map((n, i) => [n, gl.texture(imgs[i])])) };
}
// 小动作的图：用到才加载
export async function loadPics(gl, skin, names) { const l = await Promise.all(names.map(n => image(skin, n))); return Object.fromEntries(names.map((n, i) => [n, gl.texture(l[i])])); }
export function dropSkin(gl, cfg) { for (const t of Object.values(cfg.tex)) gl.g.deleteTexture(t); }
