import { RpcCancellation } from 'connection';
import { DesktopArtifactOpenOutcome, DesktopHostActions } from './DesktopHostActions';
import { DesktopDirectoryOpenButton } from './DesktopDirectoryOpenButton';
import { desktopFileRevealError, desktopOpenInAppError } from './DesktopOpenInApp';
import type { DesktopDirectoryOpenTarget, DesktopOpenInAppOption } from './DesktopOpenInApp';

/** The exact coordinates a read or an open gesture belongs to. */
interface ArtifactOpenSite {
  host: DesktopHostActions;
  sessionId: string;
  sequence: number;
  index: number;
  changed: boolean;
  scope: string;
  shown: boolean;
  generation: number;
  origin: string;
}

/** Compact artifact open control; the shared button owns all UI, tooltip and styling. */
@Component
export struct DesktopArtifactFileOpenButton {
  host?: DesktopHostActions = undefined;
  @Prop @Watch('stateChanged') sessionId: string = '';
  @Prop @Watch('stateChanged') sequence: number = 0;
  @Prop @Watch('stateChanged') index: number = 0;
  @Prop @Watch('stateChanged') changed: boolean = false;
  @Prop locale: string = 'en';
  @Prop @Watch('stateChanged') shown: boolean = true;
  @Prop @Watch('stateChanged') scope: string = '';

  @State private apps: DesktopOpenInAppOption[] = [];
  @State private loading: boolean = false;
  @State private failed: boolean = false;
  @State private busy: boolean = false;
  @State private ready: boolean = false;

  private destroyed: boolean = false;
  private generation: number = 0;
  private origin: string = '';
  private read?: RpcCancellation;
  private desktopPending?: Promise<boolean | undefined>;

  aboutToAppear(): void {
    this.destroyed = false;
    this.prepare();
  }

  aboutToDisappear(): void {
    this.destroyed = true;
    this.generation++;
    this.read?.cancel();
    this.read = undefined;
    this.desktopPending = undefined;
  }

  /** Scope, coordinates, visibility, host and destruction all invalidate pending work. */
  private stateChanged(): void {
    this.invalidate();
    const generation = this.generation;
    void Promise.resolve().then((): void => {
      if (this.generation === generation) { this.prepare(); }
    });
  }

  private invalidate(): void {
    this.generation++;
    this.read?.cancel();
    this.read = undefined;
    this.desktopPending = undefined;
    this.origin = '';
    this.ready = false;
    this.apps = [];
    this.loading = false;
    this.failed = false;
    this.busy = false;
  }

  /** Only a nonnegative, currently viewed caller scope is eligible. */
  private eligible(): boolean {
    if (!this.shown || this.destroyed || this.sessionId.length === 0) { return false; }
    if (this.sequence < 0 || this.index < 0) { return false; }
    return (this.scope.startsWith('presented-') && this.scope.length > 'presented-'.length) ||
      (this.scope.startsWith('changed-') && this.scope.length > 'changed-'.length);
  }

  /** Opaque route-scope identity; it is never a guessed filesystem path. */
  private routeIdentity(): string {
    return JSON.stringify([this.changed ? 'changes' : 'presented', this.sessionId, this.sequence, this.index, this.scope]);
  }

  private site(): ArtifactOpenSite | undefined {
    const host = this.host;
    if (host === undefined) { return undefined; }
    return {
      host: host, sessionId: this.sessionId, sequence: this.sequence, index: this.index,
      changed: this.changed, scope: this.scope, shown: this.shown, generation: this.generation, origin: this.origin
    };
  }

  /** The asynchronous availability reply must still belong to this exact site. */
  private alive(host: DesktopHostActions, generation: number): boolean {
    return !this.destroyed && this.host === host && this.generation === generation && this.eligible();
  }

  /** Every settled result and every launch is checked against the full site identity. */
  private current(site: ArtifactOpenSite): boolean {
    const host = this.host;
    if (host === undefined) { return false; }
    return !this.destroyed && this.ready && host === site.host &&
      this.sessionId === site.sessionId && this.sequence === site.sequence &&
      this.index === site.index && this.changed === site.changed && this.scope === site.scope &&
      this.shown === site.shown && this.generation === site.generation &&
      this.origin === site.origin && this.origin === host.artifactOrigin();
  }

  /** Authenticated desktop availability gates preparing, refreshing and opening. */
  private prepare(): void {
    const host = this.host;
    if (host === undefined || this.destroyed || !this.eligible() || this.ready || this.desktopPending !== undefined) {
      return;
    }
    const generation: number = this.generation;
    const request: Promise<boolean | undefined> = host.artifactDesktop();
    this.desktopPending = request;
    void request.then((available: boolean | undefined): void => {
      if (this.desktopPending !== request || !this.alive(host, generation)) { return; }
      this.desktopPending = undefined;
      if (available !== true || host.artifactRouteUnavailable(this.changed, this.sessionId, this.sequence, this.index)) {
        return;
      }
      const origin: string = host.artifactOrigin();
      this.origin = origin;
      this.ready = true;
      const site = this.site();
      if (site !== undefined) { void this.refresh(site); }
    });
  }

  /** Associated apps keep host order; a prior ready list survives until the read settles. */
  private async refresh(site: ArtifactOpenSite): Promise<void> {
    if (!this.current(site) || this.busy) { return; }
    const available: boolean | undefined = await site.host.artifactDesktop();
    if (!this.current(site) || this.busy || available !== true) { return; }
    this.read?.cancel();
    const cancellation = new RpcCancellation();
    this.read = cancellation;
    this.loading = true;
    this.failed = false;
    const apps: DesktopOpenInAppOption[] | undefined = await site.host.artifactApplications(
      site.changed, site.sessionId, site.sequence, site.index, cancellation);
    if (this.read !== cancellation || !this.current(site)) { return; }
    this.read = undefined;
    this.loading = false;
    this.failed = apps === undefined;
    this.apps = apps ?? [];
  }

  /** Only an explicit choice carries an app id; default and reveal persist nothing. */
  private async launch(site: ArtifactOpenSite, reveal: boolean, application: string): Promise<void> {
    if (!this.current(site) || this.busy || this.loading) { return; }
    // WebUI OpenTargetButton.tsx:62-66 在 await execute 之前同步置 inFlight/pending：
    // 这里也先占住 busy，避免 artifactDesktop() 往返期间的第二次点击越过检查。
    this.busy = true;
    try {
      const available: boolean | undefined = await site.host.artifactDesktop();
      if (!this.current(site) || this.loading || available !== true) { return; }
      const outcome: DesktopArtifactOpenOutcome = await site.host.openArtifactFile(
        site.changed, site.sessionId, site.sequence, site.index, reveal, application);
      if (!this.current(site) || outcome === DesktopArtifactOpenOutcome.SUCCESS ||
        outcome === DesktopArtifactOpenOutcome.SKIPPED) { return; }
      this.getUIContext().getPromptAction().showToast({
        message: reveal ? desktopFileRevealError(this.locale) : desktopOpenInAppError(this.locale)
      });
    } finally {
      if (this.current(site)) { this.busy = false; }
    }
  }

  private target(): DesktopDirectoryOpenTarget | undefined {
    const host = this.host;
    const site = this.site();
    if (host === undefined || site === undefined || !this.ready || !this.eligible()) { return undefined; }
    if (site.origin.length === 0 || host.artifactOrigin() !== site.origin) { return undefined; }
    if (host.artifactRouteUnavailable(this.changed, this.sessionId, this.sequence, this.index)) { return undefined; }
    const apps: DesktopOpenInAppOption[] = this.apps;
    const preferred: DesktopOpenInAppOption | undefined =
      apps.find((app: DesktopOpenInAppOption): boolean => app.systemDefault === true) ?? apps[0];
    return {
      origin: site.origin,
      path: this.routeIdentity(),
      apps: apps,
      preferredId: preferred === undefined ? '' : preferred.id,
      locale: this.locale,
      shortcut: '',
      disabled: this.busy,
      loading: this.loading,
      failed: this.failed,
      onPrepare: (): void => { void this.refresh(site); },
      onOpen: (id: string, explicit: boolean): void => {
        const app = this.apps.find((candidate: DesktopOpenInAppOption): boolean => candidate.id === id);
        if (app === undefined) { return; }
        void this.launch(site, false, explicit || app.systemDefault !== true ? app.id : '');
      },
      onReveal: (): void => { void this.launch(site, true, ''); }
    };
  }

  build() {
    DesktopDirectoryOpenButton({ target: this.target(), scope: this.scope })
  }
}
