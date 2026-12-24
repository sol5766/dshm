import katex from './KaTeX.js';
import { glyphs } from './MathOutlines.js';

// Coordinates are em units until the final SVG is emitted. Source text never enters it.
const unit = 1000;
const sizing = [.5, .6, .7, .8, .9, 1, 1.2, 1.44, 1.728, 2.074, 2.488];
const fonts = {
  mathnormal:'Math-Italic', mathit:'Main-Italic', mainit:'Main-Italic', mathbf:'Main-Bold',
  boldsymbol:'Math-BoldItalic', amsrm:'AMS-Regular', mathbb:'AMS-Regular', mathcal:'Caligraphic-Regular',
  mathfrak:'Fraktur-Regular', mathscr:'Script-Regular', mathtt:'Typewriter-Regular', mathsf:'SansSerif-Regular',
  texttt:'Typewriter-Regular', textsf:'SansSerif-Regular', textbf:'Main-Bold', textit:'Main-Italic',
  textsc:'Main-Regular', textnormal:'Main-Regular',
};
const colorPattern = /^#[0-9a-f]{3,8}$|^[a-z]{3,24}$/i;
const skipped = new Set(['katex-strut','pstrut','vlist-s']);
const invalidLayout = new Set(['katex-error','smash','lap','rlap','llap','clap','fbox','cancel-pad']);
const systemGlyphClasses = new Set(['cjk_fallback', 'hangul_fallback']);
const number = value => Math.round(value * unit);
const em = value => typeof value === 'string' && /^-?\d*\.?\d+em$/.test(value) ? Number(value.slice(0,-2)) : 0;
const safeColor = (given, fallback) => typeof given === 'string' && colorPattern.test(given) ? given : fallback;
const empty = () => ({width:0, above:0, below:0, drawing:()=>''});

function measureSystemText(node, state) {
  const value = node.text.normalize('NFC');
  // East Asian fallback characters have a full em advance in the host's typography.
  const columns = Array.from(value).reduce((count, character) => count + (/^\p{M}$/u.test(character) ? 0 : 1), 0);
  const width = Math.max(node.width ?? 0, columns) * state.scale;
  return {width, above:node.height*state.scale, below:node.depth*state.scale, drawing:(x,y)=>{
    state.systemText.push({text:value, x, baseline:y, width, size:state.scale, color:state.color,
      bold:state.bold, italic:state.italic});
    return '';
  }};
}

function measureGlyph(node, scale, activeFont, fill) {
  let width=0;
  const drawing=[];
  for (const text of node.text) {
    if (text==='\u200b') continue;
    const code=text.codePointAt(0);
    const family = [activeFont, 'Main-Regular', 'AMS-Regular'].find(name=>glyphs[name]?.glyphs[code]!==undefined);
    if (family===undefined) throw Error('Unsupported math glyph');
    const font=glyphs[family];
    const [advance,path]=font.glyphs[code];
    if (path) drawing.push({left:width,path,scale:scale*unit/font.units});
    width += advance * scale;
  }
  width=Math.max(width,(node.width??0)*scale)+Math.max(0,(node.italic??0)*scale);
  return {width,above:node.height*scale,below:node.depth*scale,drawing:(x,y)=>drawing.map(glyph=>
    `<path fill="${fill}" transform="translate(${number(x+glyph.left)} ${number(y)}) scale(${glyph.scale} ${-glyph.scale})" d="${glyph.path}"/>`).join('')};
}

function stretch(svg, height, shift, scale, fill, clips) {
  const attributes=svg.attributes;
  const viewBox=attributes.viewBox;
  if (typeof viewBox!=='string' || !/^[\d.\- ]+$/.test(viewBox)) throw Error('Unsupported math vector');
  const view=viewBox.trim().split(/ +/).map(Number);
  if (view.length!==4 || !view.every(Number.isFinite) || view[2]<=0 || view[3]<=0) {
    throw Error('Unsupported math viewport');
  }
  const [minX,minY,viewWidth,viewHeight]=view;
  const marks=svg.children.map(child=>{
    if (child instanceof katex.__domTree.PathNode) return child.toMarkup().replace('<path ', `<path fill="${fill}" `);
    if (child instanceof katex.__domTree.LineNode) {
      return child.toMarkup().replace(/ stroke="[^"]*"/, '').replace('<line', `<line stroke="${fill}"`);
    }
    throw Error('Unsupported math vector');
  }).join('');
  const slice=attributes.preserveAspectRatio==='xMinYMin slice';
  const minWidth=em(attributes.width)>20?0:em(attributes.width)*scale;
  return {width:minWidth,above:height,below:0,drawing:(x,y,width)=>{
    // ImageKit handles flattened path groups consistently. Apply the original SVG viewport explicitly.
    const left=number(x);
    const top=number(y-height+shift);
    const physicalWidth=number(Math.max(width,minWidth,0.04));
    const physicalHeight=number(height);
    const widthScale=physicalWidth/viewWidth;
    const heightScale=physicalHeight/viewHeight;
    const sliceScale=Math.max(widthScale,heightScale);
    const scaleX=slice?sliceScale:widthScale;
    const scaleY=slice?sliceScale:heightScale;
    const translateX=left-minX*scaleX;
    const translateY=top-minY*scaleY;
    const matrix=[scaleX,0,0,scaleY,translateX,translateY].map(value=>Number(value.toFixed(8))).join(' ');
    const clipId=`math-clip-${clips.length}`;
    clips.push(`<clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><rect x="${left}" y="${top}" width="${physicalWidth}" height="${physicalHeight}"/></clipPath>`);
    return `<g clip-path="url(#${clipId})"><g transform="matrix(${matrix})">${marks}</g></g>`;
  }};
}

function vertical(node, state) {
  const slots=node.children?.find(child=>child.classes?.includes('vlist-r'))?.children?.find(child=>child.classes?.includes('vlist'))?.children;
  if (!slots) throw Error('Unsupported math stack');
  const pieces=[];
  let width=0;
  for (const slot of slots) {
    const [strut, content]=slot.children??[];
    if (!strut?.classes?.includes('pstrut')||!content) throw Error('Unsupported math stack');
    const box=layout(content,state);
    const left=em(slot.style?.marginLeft)*state.scale;
    const right=em(slot.style?.marginRight)*state.scale;
    const rise=(em(slot.style?.top)+em(strut.style?.height))*state.scale;
    pieces.push({box,left,right,rise});
    width=Math.max(width,left+box.width+right);
  }
  return {width,above:node.height*state.scale,below:node.depth*state.scale,drawing:(x,y)=>pieces.map(piece=>{
    const extra=width-piece.left-piece.right-piece.box.width;
    const inset=state.align==='center'?extra/2:state.align==='right'?extra:0;
    return piece.box.drawing(x+piece.left+(piece.box.stretch?0:inset),y+piece.rise,width-piece.left-piece.right);
  }).join('')};
}

function scaled(state, node) {
  const classes=node.classes??[];
  let family=state.font;
  let scale=state.scale;
  let align=state.align;
  let delimiter=state.delimiter;
  for (const name of classes) {
    if (fonts[name]!==undefined) family=fonts[name];
    if (name==='mfrac'||name==='op-limits'||name==='col-align-c') align='center';
    if (name==='col-align-l') align='left';
    if (name==='col-align-r') align='right';
    if (name==='delimsizing') delimiter=true;
    if (name==='large-op') family='Size2-Regular';
    if (name==='small-op') family='Size1-Regular';
  }
  const to=classes.find(name=>/^size\d+$/.test(name));
  if (to&&classes.includes('katex-sizing')) {
    const from=classes.find(name=>/^reset-size\d+$/.test(name));
    const next=sizing[Number(to.slice(4))-1];
    if (next) scale *= next/(sizing[Number(from?.slice(10))-1]??1);
  } else if (to&&delimiter&&Number(to.slice(4))<=4) family=`Size${to.slice(4)}-Regular`;
  return {scale,font:family,align,delimiter,color:safeColor(node.style?.color,state.color),clips:state.clips,
    systemText:state.systemText,bold:state.bold||classes.includes('textbf'),italic:state.italic||classes.includes('textit')};
}

function layout(node, outer) {
  const classes=node.classes??[];
  if (classes.some(name=>skipped.has(name))) return empty();
  if (classes.some(name=>invalidLayout.has(name))) throw Error('Unsupported math layout');
  const state=scaled(outer,node);
  if (node instanceof katex.__domTree.SymbolNode) {
    return classes.some(name=>systemGlyphClasses.has(name)) ? measureSystemText(node,state) :
      measureGlyph(node,state.scale,state.font,state.color);
  }
  if (classes.includes('vlist-t')) return vertical(node,state);
  if (classes.includes('frac-line')||classes.includes('overline-line')||classes.includes('underline-line')) {
    const height=Math.max(0.025,em(node.style?.borderBottomWidth)*state.scale);
    return {width:0,above:height,below:0,stretch:true,drawing:(x,y,width)=>
      `<rect x="${number(x)}" y="${number(y-height)}" width="${number(width)}" height="${number(height)}" fill="${state.color}"/>`};
  }
  const svg=node instanceof katex.__domTree.SvgNode?node:node.children?.find(child=>child instanceof katex.__domTree.SvgNode);
  if (svg) {
    const height=em(svg.attributes.height)*state.scale;
    const measured=Math.max(0.01,height);
    const box=stretch(svg,measured,classes.includes('hide-tail')?0.08*state.scale:0,state.scale,state.color,state.clips);
    return {...box,width:Math.max(box.width,em(node.style?.minWidth)*state.scale),stretch:true};
  }
  const pieces=[];
  let width=(em(node.style?.paddingLeft)+em(node.style?.marginLeft))*state.scale;
  for (const child of node.children??[]) {
    const box=layout(child,state);
    pieces.push({box,offset:width});
    width += box.width;
  }
  width+= (em(node.style?.paddingRight)+em(node.style?.marginRight))*state.scale;
  width=Math.max(width,em(node.style?.width)*state.scale,em(node.style?.minWidth)*state.scale);
  const dy=em(node.style?.top)*state.scale;
  return {width,above:(node.height??0)*outer.scale,below:(node.depth??0)*outer.scale,drawing:(x,y)=>
    pieces.map(piece=>piece.box.drawing(x+piece.offset,y+dy,piece.box.width)).join('')};
}

export function nativeVector(source, display, color) {
  if (!source || source.length>4096) return undefined;
  try {
    const tree=katex.__renderToHTMLTree(source,{displayMode:display,strict:'ignore',trust:false,throwOnError:true,maxExpand:500,maxSize:20});
    const clips=[];
    const systemText=[];
    const foreground=safeColor(color,'#222222');
    const diagram=layout(tree,{scale:1,font:'Main-Regular',align:'left',delimiter:false,color:foreground,clips,systemText,
      bold:false,italic:false});
    const border=0.05;
    const width=Math.max(0.15,diagram.width+2*border);
    let height=Math.max(0.55,diagram.above+diagram.below+2*border);
    if (!Number.isFinite(width)||!Number.isFinite(height)||width>400||height>100) return undefined;
    let baseline=diagram.above+border;
    let drawing=diagram.drawing(border,baseline,width-2*border);
    if (systemText.length>128) return undefined;
    if (systemText.length>0) {
      // Keep ink from the system font inside the bitmap without moving formula geometry relative to its baseline.
      const top=Math.min(0,...systemText.map(run=>run.baseline-run.size*0.92-border));
      const bottom=Math.max(height,...systemText.map(run=>run.baseline+run.size*0.18+border));
      baseline-=top;
      height=bottom-top;
      for (const run of systemText) run.baseline-=top;
      if (drawing && top<0) drawing=`<g transform="translate(0 ${number(-top)})">${drawing}</g>`;
      if (!drawing) drawing=`<rect width="${number(width)}" height="${number(height)}" fill="none"/>`;
    }
    const definitions=clips.length===0?'':`<defs>${clips.join('')}</defs>`;
    if (!drawing||height>100||drawing.length+definitions.length>1500000) return undefined;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${number(width)} ${number(height)}" width="${number(width)}" height="${number(height)}">${definitions}${drawing}</svg>`;
    return {svg,width,height,baseline,foreground,systemText};
  } catch (_) { return undefined; }
}
