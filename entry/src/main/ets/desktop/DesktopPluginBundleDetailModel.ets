import { getString, parseJson } from 'connection';
import type { RpcResult } from 'connection';

export interface DesktopBundleDocument {
  status: 'none' | 'loading' | 'found' | 'error';
  markdown: string;
  failure: string;
  /** Exact coordinates of the document read from the Host, reused for relative images. */
  bundle: string;
  document: string;
  sources: string[];
}

interface DesktopBundleDocumentIdentity {
  name: string;
  language: string;
  fromNpm: boolean;
}

interface DesktopBundleDocumentEntry {
  sequence: number;
  document: DesktopBundleDocument;
}

type DesktopBundleDocumentCall = (endpoint: string, body: Record<string, Object | null>) => Promise<RpcResult>;
type DesktopBundleDocumentListener = (document: DesktopBundleDocument) => void;

const MIRROR_REGISTRY: string = 'https://registry.npmmirror.com/';
const DESKTOP_BUNDLE_DOCUMENT_LOCALES: string[] = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];

export function desktopBundleDocumentLanguage(preference: string, systemLanguages: string[]): string {
  const configured = preference.toLowerCase();
  if (DESKTOP_BUNDLE_DOCUMENT_LOCALES.includes(configured)) { return configured; }
  for (const tag of systemLanguages) {
    const primary = tag.toLowerCase().replaceAll('_', '-').split('-')[0];
    if (DESKTOP_BUNDLE_DOCUMENT_LOCALES.includes(primary)) { return primary; }
  }
  return 'en';
}

export function emptyDesktopBundleDocument(): DesktopBundleDocument {
  return { status: 'none', markdown: '', failure: '', bundle: '', document: '', sources: [] };
}

function detailFailure(result: RpcResult): string {
  return result.error?.code === 'plugin-manager/detail-unavailable' ?
    getString(parseJson(result.error.details), 'reason') ?? 'other' : 'other';
}

/** Cache detail reads by package, version and locale for the lifetime of one Host view. */
export class DesktopPluginBundleDetailModel {
  private readonly call: DesktopBundleDocumentCall;
  private readonly onChange: DesktopBundleDocumentListener;
  private readonly entries: Map<string, DesktopBundleDocumentEntry> = new Map();
  private selected?: DesktopBundleDocumentIdentity;
  private selectedKey: string = '';
  private sequence: number = 0;
  private disposed: boolean = false;

  constructor(call: DesktopBundleDocumentCall, onChange: DesktopBundleDocumentListener) {
    this.call = call;
    this.onChange = onChange;
  }

  open(name: string, version: string, language: string, fromNpm: boolean): void {
    const key = JSON.stringify([name, version || null, language]);
    if (this.selectedKey === key || this.disposed) { return; }
    const subject: DesktopBundleDocumentIdentity = { name: name, language: language, fromNpm: fromNpm };
    this.selectedKey = key;
    this.selected = subject;
    const existing = this.entries.get(key);
    if (existing === undefined) { this.read(key, subject); }
    else { this.onChange(existing.document); }
  }

  retry(): void {
    if (this.selected !== undefined && !this.disposed) {
      this.read(this.selectedKey, this.selected);
    }
  }

  close(): void {
    if (!this.selectedKey) { return; }
    this.selected = undefined;
    this.selectedKey = '';
    this.onChange(emptyDesktopBundleDocument());
  }

  dispose(): void {
    this.disposed = true;
    this.entries.clear();
  }

  private record(key: string, sequence: number, document: DesktopBundleDocument): void {
    this.entries.set(key, { sequence: sequence, document: document });
    if (key === this.selectedKey) { this.onChange(document); }
  }

  private isCurrent(key: string, sequence: number): boolean {
    return !this.disposed && this.entries.get(key)?.sequence === sequence;
  }

  private async read(key: string, subject: DesktopBundleDocumentIdentity): Promise<void> {
    const sequence = ++this.sequence;
    const loading: DesktopBundleDocument = { status: 'loading', markdown: '', failure: '',
      bundle: subject.name, document: '', sources: [] };
    this.record(key, sequence, loading);
    const sources: string[] = [];
    if (subject.fromNpm) {
      const fastest = await this.call('pluginRegistryProbe/fastest', {});
      if (!this.isCurrent(key, sequence)) { return; }
      if (fastest.ok && fastest.value === MIRROR_REGISTRY) { sources.push('npmmirror'); }
    }
    const options: Record<string, Object> = { 'npmFileSources': sources };
    const result = await this.call('pluginManager/readBundleDetail', {
      'name': subject.name, 'language': subject.language, 'options': options
    });
    if (!this.isCurrent(key, sequence)) { return; }
    if (!result.ok) {
      this.record(key, sequence, { status: 'error', markdown: '', failure: detailFailure(result),
        bundle: subject.name, document: '', sources: [] });
      return;
    }
    const markdown = getString(result.value, 'status') === 'found' ? getString(result.value, 'markdown') ?? '' : '';
    // Keep the exact document coordinates returned with this markdown; relative images must
    // read from the same document rather than a path reconstructed by the view.
    const documentPath = getString(result.value, 'path') ?? '';
    const document: DesktopBundleDocument = markdown.trim() ?
      { status: 'found', markdown: markdown, failure: '', bundle: subject.name,
        document: documentPath, sources: sources } : emptyDesktopBundleDocument();
    this.record(key, sequence, document);
  }
}
