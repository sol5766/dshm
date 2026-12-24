/**
 * Visible picker copy from the bundled WebUI dictionaries: the workspace
 * package supplies add/loading/search/noResults, the conversation package the
 * empty-anchor prompt. Eight locales match the other native label tables.
 */
export interface DesktopWorkspacePickerLabels {
  addWorkspace: string;
  loading: string;
  search: string;
  noResults: string;
  chooseWorkspace: string;
}

const LABELS: Record<string, DesktopWorkspacePickerLabels> = {
  'zh': {
    addWorkspace: '添加工作区…',
    loading: '正在加载工作区…',
    search: '搜索工作区',
    noResults: '未找到匹配的工作区',
    chooseWorkspace: '选择工作区'
  },
  'en': {
    addWorkspace: 'Add workspace…',
    loading: 'Loading workspaces…',
    search: 'Search workspaces',
    noResults: 'No matching workspaces',
    chooseWorkspace: 'Choose workspace'
  },
  'ja': {
    addWorkspace: 'ワークスペースを追加…',
    loading: 'ワークスペースを読み込み中…',
    search: 'ワークスペースを検索',
    noResults: '一致するワークスペースがありません',
    chooseWorkspace: 'ワークスペースを選択'
  },
  'es': {
    addWorkspace: 'Agregar espacio de trabajo…',
    loading: 'Cargando espacios de trabajo…',
    search: 'Buscar espacios de trabajo',
    noResults: 'No se encontraron espacios de trabajo',
    chooseWorkspace: 'Elige espacio de trabajo'
  },
  'fr': {
    addWorkspace: 'Ajouter un espace de travail…',
    loading: 'Chargement des espaces de travail…',
    search: 'Rechercher des espaces de travail',
    noResults: 'Aucun espace de travail correspondant',
    chooseWorkspace: 'Choisir un espace de travail'
  },
  'de': {
    addWorkspace: 'Arbeitsbereich hinzufügen…',
    loading: 'Arbeitsbereiche werden geladen…',
    search: 'Arbeitsbereiche suchen',
    noResults: 'Keine passenden Arbeitsbereiche',
    chooseWorkspace: 'Wählen Sie einen Arbeitsbereich'
  },
  'ru': {
    addWorkspace: 'Добавить рабочее пространство…',
    loading: 'Загрузка рабочих областей…',
    search: 'Поиск рабочих областей',
    noResults: 'Подходящие рабочие области не найдены',
    chooseWorkspace: 'Выберите рабочее пространство'
  },
  'pt': {
    addWorkspace: 'Adicionar espaço de trabalho…',
    loading: 'Carregando áreas de trabalho…',
    search: 'Buscar espaços de trabalho',
    noResults: 'Nenhum espaço de trabalho correspondente',
    chooseWorkspace: 'Escolha o espaço de trabalho'
  }
};

export function desktopWorkspacePickerLabels(locale: string): DesktopWorkspacePickerLabels {
  return LABELS[locale] ?? LABELS['en'];
}
