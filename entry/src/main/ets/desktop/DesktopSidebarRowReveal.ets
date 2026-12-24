/**
 * Sidebar row-end visibility, mirroring the WebUI `Rows.module.css` rules.
 *
 * `hoverCapable` stands in for `@media (hover: hover)`. With hover the action
 * strip is an overlay: it appears while the pointer is on the row, while real
 * keyboard focus sits in the row or its own buttons, or while one of the row's
 * menus is open, and the resting cell shows the timestamp/pin indicator at
 * rest. Without hover the strip is permanent so touch users can reach it, but
 * only the pinned action survives and the timestamp is dropped; a pending
 * status label keeps its slot.
 */
export interface DesktopSidebarRowRevealInput {
  hoverCapable: boolean;
  hovered: boolean;
  keyboardFocused: boolean;
  menuOpen: boolean;
  pinned: boolean;
  archived: boolean;
  blank: boolean;
  /** A pending/approval label occupies the trailing cell instead of a time. */
  trailingStatus: boolean;
  pinActionAllowed: boolean;
  archiveActionAllowed: boolean;
  restoreActionAllowed: boolean;
}

export interface DesktopSidebarRowReveal {
  showActions: boolean;
  showResting: boolean;
  showRestingPin: boolean;
  showMenu: boolean;
  showQuickArchive: boolean;
  showQuickPin: boolean;
  showQuickRestore: boolean;
}

export function desktopSidebarRowReveal(input: DesktopSidebarRowRevealInput): DesktopSidebarRowReveal {
  if (input.blank) {
    return {
      showActions: false, showResting: false, showRestingPin: false,
      showMenu: false, showQuickArchive: false, showQuickPin: false, showQuickRestore: false
    };
  }
  if (!input.hoverCapable) {
    // `order: -1` keeps the pinned action first, and every other quick action
    // is hidden, so only unpin stays reachable without a menu.
    const showQuickPin: boolean = !input.archived && input.pinned && input.pinActionAllowed;
    return {
      showActions: true,
      showResting: input.trailingStatus,
      showRestingPin: !input.archived && input.pinned && !showQuickPin,
      showMenu: true,
      showQuickArchive: false,
      showQuickPin: showQuickPin,
      showQuickRestore: false
    };
  }
  const showActions: boolean = input.hovered || input.keyboardFocused || input.menuOpen;
  return {
    showActions: showActions,
    showResting: !showActions,
    showRestingPin: !showActions && !input.archived && input.pinned,
    showMenu: showActions,
    showQuickArchive: showActions && !input.archived && input.archiveActionAllowed,
    showQuickPin: showActions && !input.archived && input.pinActionAllowed,
    showQuickRestore: showActions && input.archived && input.restoreActionAllowed
  };
}

export interface DesktopWorkspaceRowRevealInput {
  hoverCapable: boolean;
  hovered: boolean;
  /** A real key press moved focus onto the row body or one of its own buttons. */
  keyboardFocused: boolean;
  menuOpen: boolean;
  expanded: boolean;
  /** The ungrouped bucket renders no actions at all. */
  hasActions: boolean;
}

export function desktopWorkspaceRowActionsVisible(input: DesktopWorkspaceRowRevealInput): boolean {
  if (!input.hasActions) {
    return false;
  }
  // Without hover the WebUI keys the strip off `aria-expanded`; a collapsed
  // group keeps it hidden even while its row-body menu is open. A real key press
  // is the one exception: touch never sets `keyboardFocused` (the row body is
  // `focusOnTouch(false)` and a pointer press drops keyboard modality), so on a
  // no-hover screen with a hardware keyboard Tab still reaches the row buttons.
  if (!input.hoverCapable) {
    return input.expanded || input.keyboardFocused;
  }
  return input.hovered || input.keyboardFocused || input.menuOpen;
}
