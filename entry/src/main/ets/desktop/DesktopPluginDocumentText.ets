/**
 * 插件详情里 README 的 HTML → Markdown 归一化。
 *
 * 【为什么需要】原版插件页用带 raw-HTML 的 Markdown 渲染 README，社区包普遍写
 * `<h1 align="center">`、`<p align="center">`、`<a href><img …></a>`（badge）。
 * 本机 `MarkdownRenderer` 不吃原始 HTML，直接把标签当正文吐出来（真机可见
 * `<h1 align="center">dsh-cost-meter</h1>` 这类原文）。
 *
 * 【边界】这里只做**保守的标签改写**：能把标题/段落/加粗/行内代码/链接/图片/列表/详情
 * 折叠块换成等价 Markdown；剩下不认识的标签一律剥掉，绝不执行、绝不注入。
 * 远程图片仍按渲染器既有能力处理（不额外放开网络加载）。
 */

/** 折叠块 `<summary>` 的可见标题转成加粗段落，避免整段消失 */
function replaceSummary(source: string): string {
  return source.replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi,
    (match: string, body: string): string => `**${body.trim()}**`);
}

/** `<h1>…</h6>` → `# …`；保留级别，去掉标签上的 align 等属性 */
function replaceHeadings(source: string): string {
  let result: string = source;
  for (let level: number = 1; level <= 6; level += 1) {
    const pattern: RegExp = new RegExp(`<h${level}[^>]*>([\\s\\S]*?)</h${level}>`, 'gi');
    const marks: string = '#'.repeat(level);
    result = result.replace(pattern,
      (match: string, body: string): string => `\n${marks} ${body.trim()}\n`);
  }
  return result;
}

/** `<a href="u"><img src="s" alt="a"></a>` → `![a](s)`；纯文本链接 → `[文本](u)` */
function replaceLinks(source: string): string {
  const withImage: string = source.replace(
    /<a\s[^>]*href\s*=\s*"([^"]*)"[^>]*>\s*<img\s[^>]*src\s*=\s*"([^"]*)"[^>]*alt\s*=\s*"([^"]*)"[^>]*\/?>\s*<\/a>/gi,
    (match: string, href: string, src: string, alt: string): string => `![${alt}](${src})`);
  return withImage.replace(/<a\s[^>]*href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
    (match: string, href: string, body: string): string => `[${body.trim()}](${href})`);
}

/** 独立 `<img>` → `![alt](src)`（alt 缺失时留空） */
function replaceImages(source: string): string {
  const withAlt: string = source.replace(
    /<img\s[^>]*alt\s*=\s*"([^"]*)"[^>]*src\s*=\s*"([^"]*)"[^>]*\/?>/gi,
    (match: string, alt: string, src: string): string => `![${alt}](${src})`);
  const withSrcFirst: string = withAlt.replace(
    /<img\s[^>]*src\s*=\s*"([^"]*)"[^>]*alt\s*=\s*"([^"]*)"[^>]*\/?>/gi,
    (match: string, src: string, alt: string): string => `![${alt}](${src})`);
  return withSrcFirst.replace(/<img\s[^>]*src\s*=\s*"([^"]*)"[^>]*\/?>/gi,
    (match: string, src: string): string => `![](${src})`);
}

/** 行内语义标签换成 Markdown 记号 */
function replaceInlineMarks(source: string): string {
  let result: string = source;
  result = result.replace(/<\/?(strong|b)>/gi, '**');
  result = result.replace(/<\/?(em|i)>/gi, '*');
  result = result.replace(/<\/?code>/gi, '`');
  result = result.replace(/<br\s*\/?>/gi, '\n');
  return result;
}

/** 列表项统一成 `- `，其余列表标签剥掉 */
function replaceListItems(source: string): string {
  const items: string = source.replace(/<li[^>]*>/gi, '\n- ');
  return items.replace(/<\/li>/gi, '').replace(/<\/?(ul|ol)[^>]*>/gi, '\n');
}

/** 去掉 markdown 里不吃的残余标签（div/p/span/details/font/sup/…） */
function stripRemainingTags(source: string): string {
  return source.replace(/<\/?[a-zA-Z][^>]*>/g, '');
}

/** 压掉三连以上空行，保留段落间隔 */
function collapseBlankLines(source: string): string {
  return source.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
}

/**
 * README 原文（可能含 HTML）→ 保守的 Markdown。
 * 空输入原样返回；转换后为空则回退原文，避免把内容“洗没”。
 */
export function desktopPluginDocumentText(raw: string): string {
  const source: string = raw !== undefined && raw !== null ? raw : '';
  if (source.trim().length === 0) {
    return source;
  }
  let result: string = replaceLinks(source);
  result = replaceImages(result);
  result = replaceHeadings(result);
  result = replaceSummary(result);
  result = replaceInlineMarks(result);
  result = replaceListItems(result);
  result = stripRemainingTags(result);
  result = collapseBlankLines(result);
  return result.trim().length === 0 ? source : result;
}
