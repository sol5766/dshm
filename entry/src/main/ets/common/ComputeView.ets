import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { fileIo } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN = 0x0000;
const TAG = 'DSHM-ComputeView';
const READY_REL = 'dsh/home/webcompute-ready.json';
const POLL_MS = 3000;

interface WebComputeReady {
  url: string;
  token: string;
  port: number;
  pid: number;
  startedAt: string;
}

/**
 * 计算视图：一个 1×1 的 ArkWeb 页面，常驻在主窗的 Stack 里。
 *
 * 【它做什么】宿主插件 `@deepseek-ai/dshm-webcompute` 在 127.0.0.2 上起一个
 * loopback 页面，把 URL/token 原子写入 `<filesDir>/dsh/home/webcompute-ready.json`。
 * 本组件只做三件事：读这个文件、把 URL 放进 Web、渲染进程退出后重新读——没有
 * runJavaScript、没有 javaScriptProxy、没有 ArkTS 侧任务队列。任务与结果都在
 * 页面 ↔ 宿主插件之间完成，ArkTS 只提供"有 JIT 的容器"。
 *
 * 【为什么是 1×1 而不是隐藏】ArkWeb 对不可见/后台页面会节流甚至回收；1×1 可见
 * 组件在探针实验里能稳定跑 Worker。它几乎不占布局，也别让它吃掉触摸（1×1）。
 *
 * 【为什么必须和 UI 分渲染进程】EntryAbility.applyWebMemoryProfile() 已把
 * RenderProcessMode 设为 MULTIPLE：计算页崩溃/死循环只影响自己，不会把 DSH
 * 的 Web UI 一起带走。代价是每个 Web 一个渲染进程，内存换隔离。
 */
@Component
export struct ComputeView {
  private controller: webview.WebviewController = new webview.WebviewController();
  @State url: string = '';
  private timer: number = -1;
  private stopped: boolean = false;

  /** 把 ComputeView 自身的关键事件落盘，避免 hilog 缓冲把现场冲掉。 */
  private diag(line: string): void {
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      const path: string = `${ctx.filesDir}/diag-compute-web`;
      const f = fileIo.openSync(path,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.APPEND);
      fileIo.writeSync(f.fd, `${new Date().toISOString()} ${line}\n`);
      fileIo.closeSync(f);
    } catch (e) {
      // 诊断失败不阻断计算视图。
    }
  }

  aboutToAppear(): void {
    hilog.info(DOMAIN, TAG, 'ComputeView mounted');
    this.diag('mounted');
    this.stopped = false;
    this.refresh();
  }

  aboutToDisappear(): void {
    this.stopped = true;
    this.cancel();
  }

  private cancel(): void {
    if (this.timer >= 0) {
      clearTimeout(this.timer);
      this.timer = -1;
    }
  }

  private schedule(): void {
    if (this.stopped) {
      return;
    }
    this.cancel();
    this.timer = setTimeout(() => this.refresh(), POLL_MS);
  }

  private refresh(): void {
    if (this.stopped) {
      return;
    }
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      const path: string = `${ctx.filesDir}/${READY_REL}`;
      if (fileIo.accessSync(path)) {
        const info = JSON.parse(fileIo.readTextSync(path)) as WebComputeReady;
        if (typeof info.url === 'string' && info.url.length > 0 && info.url !== this.url) {
          hilog.info(DOMAIN, TAG, '计算视图加载 %{public}s', info.url);
          this.diag(`url ${info.url}`);
          this.url = info.url;
          /*
           * 【为什么必须显式 loadUrl】Web 组件的 src 是声明期参数；运行期只改
           * @State url 不保证让已经创建的 Web 重新导航。Host 每次重启都会换端口，
           * 而 webcompute-ready.json 在新 Host 落盘前仍是上一进程的旧端口 ——
           * 不重新 loadUrl 就会永久停在 ERR_CONNECTION_REFUSED。
           */
          try {
            this.controller.loadUrl(info.url);
            this.diag('loadUrl ok');
          } catch (e) {
            this.diag(`loadUrl failed ${(e as Error).message}`);
          }
        }
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, '读取 webcompute-ready.json 失败：%{public}s', (err as Error).message);
    }
    this.schedule();
  }

  build() {
    Stack() {
      /* 页面未绘制时的底色：与计算页 #0b0d12 一致，避免刺眼的红条。 */
      Row()
        .width('100%')
        .height(10)
        .backgroundColor('#0b0d12')
      if (this.url.length > 0) {
        Web({ src: this.url, controller: this.controller })
          .width('100%')
          .height(10)
          .position({ x: 0, y: 0 })
          .javaScriptAccess(true)
          .domStorageAccess(false)
          .fileAccess(false)
          .onControllerAttached(() => {
            this.diag('controller-attached');
            if (this.url.length > 0) {
              try {
                this.controller.loadUrl(this.url);
                this.diag('controller-attached loadUrl');
              } catch (e) {
                this.diag(`controller-attached loadUrl failed ${(e as Error).message}`);
              }
            }
          })
          .onPageBegin(() => {
            hilog.info(DOMAIN, TAG, '计算页开始加载');
            this.diag('page-begin');
          })
          .onPageEnd(() => {
            hilog.info(DOMAIN, TAG, '计算页加载完成');
            this.diag('page-end');
          })
          .onConsole((event?: OnConsoleEvent) => {
            if (event !== undefined) {
              this.diag(`console ${event.message.getMessage()}`);
            }
            return false;
          })
          .onErrorReceive((event?: OnErrorReceiveEvent) => {
            if (event !== undefined) {
              this.diag(`error ${event.error.getErrorInfo()} url=${event.request.getRequestUrl()}`);
            }
          })
          .onRenderExited((event) => {
            hilog.warn(DOMAIN, TAG, '计算视图渲染进程退出：%{public}s', String(event.renderExitReason));
            this.diag(`render-exit ${String(event.renderExitReason)}`);
            this.url = '';
            this.schedule();
          })
      }
    }
    .width('100%')
    .height(10)
    .position({ x: 0, y: 0 })
    .zIndex(1000)
  }
}
