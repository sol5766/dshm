export interface DesktopMarkdownYamlField {
  key: string;
  value: string;
  block: boolean;
}

export function desktopMarkdownYamlFields(source: string): DesktopMarkdownYamlField[] | undefined;
