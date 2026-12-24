import { getArray, getBoolean, getField, getNumber, getString, isRecord, parseJson } from 'connection';
import { DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT } from './DesktopDirectWorkspaceSeed';

const READ_ARGS: Set<string> = new Set<string>(['file_path', 'offset', 'limit']);
const BASH_ARGS: Set<string> = new Set<string>(['command', 'description', 'workdir', 'timeoutMs', 'run_in_background']);
const GLOB_ARGS: Set<string> = new Set<string>(['pattern', 'path']);
const GREP_ARGS: Set<string> = new Set<string>(['pattern', 'path', 'include']);
const INVALID_PATH: RegExp = new RegExp('[\\r\\n\\u0000\\\\]');
const LANGUAGE_HINT: RegExp = new RegExp('^[a-zA-Z0-9_+#-]{1,32}$');
const PROMOTED_BASH: RegExp = new RegExp('(?:^|\\n)\\[still running after [0-9]+ms; moved to background job [^\\r\\n]+\\]$');

function usesArguments(args: Object, fields: Set<string>): boolean {
  return Object.keys(args).every((key: string): boolean => fields.has(key));
}

function validPath(path: string): boolean {
  return path.length > 0 && path.length <= 4096 && !INVALID_PATH.test(path);
}

function resolvePath(cwd: string, requested: string): string {
  if (!cwd.startsWith('/') || !validPath(cwd) || !validPath(requested)) { return ''; }
  const segments: string[] = [];
  const path = requested.startsWith('/') ? requested : cwd + '/' + requested;
  for (const segment of path.split('/')) {
    if (segment === '..') { segments.pop(); }
    else if (segment && segment !== '.') { segments.push(segment); }
  }
  return '/' + segments.join('/');
}

function validRead(args: Object, cwd: string, meta: Object, text: string): boolean {
  const path = getString(meta, 'path');
  const requested = getString(args, 'file_path');
  const offset = getNumber(meta, 'offset');
  const total = getNumber(meta, 'totalLines');
  const lines = getArray(meta, 'lines');
  const lang = getField(meta, 'lang');
  const limit = getNumber(args, 'limit');
  const requestedOffset = getField(args, 'offset');
  if (!usesArguments(args, READ_ARGS) || !requested || !path || !validPath(path) || path !== resolvePath(cwd, requested) ||
    offset === undefined || !Number.isSafeInteger(offset) || offset < 1 ||
    total === undefined || !Number.isSafeInteger(total) || total < 0 ||
    lines === undefined || lines.length > text.length || lines.length > total - offset + 1 ||
    (requestedOffset === undefined ? 1 : requestedOffset) !== offset ||
    (getField(args, 'limit') !== undefined &&
      (limit === undefined || !Number.isSafeInteger(limit) || limit < 1 || limit < lines.length)) ||
    Object.keys(meta).length !== (lang === undefined ? 4 : 5) ||
    (lang !== undefined && (typeof lang !== 'string' || !LANGUAGE_HINT.test(lang)))) { return false; }

  const rows: string[] = [];
  let renderedLength = 0;
  for (const line of lines) {
    const index = offset + rows.length;
    const content = getString(line, 'text');
    if (content === undefined || content.length > text.length || content.includes('\n') ||
      Object.keys(line).length !== 2 || getNumber(line, 'number') !== index) { return false; }
    const row = `${index}: ${content}`;
    renderedLength += row.length + 1;
    if (renderedLength > text.length) { return false; }
    rows.push(row);
  }
  const end = offset - 1 + rows.length;
  if (rows.length === 0 && total !== 0 && end >= total) { return false; }
  const body = `<path>${path}</path>\n<type>file</type>\n<content>\n` + (rows.length > 0 ? rows.join('\n') + '\n\n' : '');
  if (!text.startsWith(body)) { return false; }
  const footer = text.slice(body.length);
  if (end === total) { return footer === `(End of file - total ${total} lines)\n</content>`; }
  const capped = `(Output capped. Showing lines ${offset}-${end}. Use offset=${end + 1} to continue.)\n</content>`;
  const page = `(Showing lines ${offset}-${end} of ${total}. Use offset=${end + 1} to continue.)\n</content>`;
  return ((limit === undefined || rows.length < limit) && footer === capped) ||
    ((limit === undefined || rows.length === limit) && footer === page);
}

function validBash(args: Object, cwd: string, meta: Object, text: string): boolean {
  const recorded = getString(meta, 'cwd');
  const override = getString(args, 'workdir');
  const wait = getNumber(args, 'timeoutMs');
  const background = getField(args, 'run_in_background');
  const description = getField(args, 'description');
  if (!usesArguments(args, BASH_ARGS) || !getString(args, 'command')?.trim() ||
    (description !== undefined && typeof description !== 'string') ||
    (getField(args, 'workdir') !== undefined && override === undefined) ||
    (background !== undefined && background !== false) ||
    (getField(args, 'timeoutMs') !== undefined && (wait === undefined || !Number.isSafeInteger(wait) || wait < 1)) ||
    !recorded || Object.keys(meta).length !== 1 || !validPath(recorded)) { return false; }
  return recorded === resolvePath(cwd, override ?? cwd) && !text.startsWith('started background job ') &&
    !PROMOTED_BASH.test(text);
}

function validGlob(paths: Object[], count: number, truncated: boolean, text: string): boolean {
  if (count === 0) { return paths.length === 0 && !truncated && text === 'No files found'; }
  if (paths.length === 0 || paths.length > count || paths.length > text.length) { return false; }
  const displayed: string[] = [];
  let renderedLength = 0;
  for (const path of paths) {
    if (typeof path !== 'string' || !validPath(path)) { return false; }
    renderedLength += path.length + 1;
    if (renderedLength > text.length + 1) { return false; }
    displayed.push(path);
  }
  const body = displayed.join('\n');
  return truncated ? text === body || text.startsWith(body + '\n') : displayed.length === count && text === body;
}

function validGrep(files: Object[], count: number, truncated: boolean, text: string): boolean {
  if (count === 0) { return files.length === 0 && !truncated && text === 'No matches found'; }
  const split = text.indexOf('\n\n');
  if (split < 0 || files.length === 0 || files.length > text.length) { return false; }
  const names: Set<string> = new Set<string>();
  const sections: string[] = [];
  let shown = 0;
  let renderedLength = 0;
  for (const file of files) {
    const path = getString(file, 'path');
    const matches = getArray(file, 'matches');
    if (!path || names.has(path) || !validPath(path) || matches === undefined || matches.length === 0 ||
      Object.keys(file).length !== 2 || shown + matches.length > count || shown + matches.length > text.length) { return false; }
    names.add(path);
    shown += matches.length;
    const rows: string[] = [path];
    renderedLength += path.length + 1;
    for (const match of matches) {
      const number = getNumber(match, 'lineNumber');
      const line = getString(match, 'line');
      if (number === undefined || !Number.isSafeInteger(number) || number < 1 || line === undefined ||
        line.length > text.length || line.includes('\n') || Object.keys(match).length !== 2) { return false; }
      const row = `Line ${number}: ${line}`;
      renderedLength += row.length + 1;
      if (renderedLength > text.length) { return false; }
      rows.push(row);
    }
    sections.push(rows.join('\n'));
  }
  const header = text.slice(0, split);
  const body = sections.join('\n\n');
  const recorded = text.slice(split + 2);
  const completeHeader = `Found ${count} ${count === 1 ? 'match' : 'matches'}`;
  if (!truncated) { return shown === count && header === completeHeader && recorded === body; }
  const pageCount = new RegExp('^Found ([0-9]+) of ' + count + ' matches$').exec(header);
  const retained = pageCount === null ? count : Number(pageCount[1]);
  return (header === completeHeader || pageCount !== null && retained >= shown && retained < count) &&
    (recorded === body || recorded.startsWith(body + '\n\n'));
}

function validSearch(name: string, args: Object, meta: Object, text: string): boolean {
  const glob = name === 'glob';
  const count = getNumber(meta, 'total');
  const truncated = getBoolean(meta, 'truncated');
  const path = getField(args, 'path');
  const include = getField(args, 'include');
  const rows = getArray(meta, glob ? 'paths' : 'files');
  if (!usesArguments(args, glob ? GLOB_ARGS : GREP_ARGS) || !getString(args, 'pattern')?.trim() ||
    (path !== undefined && (typeof path !== 'string' || !validPath(path))) ||
    (include !== undefined && typeof include !== 'string') || Object.keys(meta).length !== 4 ||
    count === undefined || !Number.isSafeInteger(count) || count < 0 || truncated === undefined ||
    getString(meta, 'shape') !== (glob ? 'paths' : 'matches') || rows === undefined) { return false; }
  return glob ? validGlob(rows, count, truncated, text) : validGrep(rows, count, truncated, text);
}

/** Verify the persisted B71 result shape while retaining the original event and payload for display. */
export function validDirectToolResultMetadata(name: string, args: string, cwd: string, metadata: Object | undefined,
  message: Object | undefined): boolean {
  if (metadata === undefined) { return true; }
  if (!isRecord(metadata)) { return false; }
  const inputs = parseJson(args);
  const blocks = getArray(message, 'content');
  if (inputs === undefined || !isRecord(inputs) || blocks?.length !== 1 ||
    getString(blocks[0], 'type') !== 'text') { return false; }
  const text = getString(blocks[0], 'text');
  if (text === undefined || text.length > DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT) { return false; }
  if (name === 'read') { return validRead(inputs, cwd, metadata, text); }
  if (name === 'bash') { return validBash(inputs, cwd, metadata, text); }
  return (name === 'glob' || name === 'grep') && validSearch(name, inputs, metadata, text);
}
