import { watchQrMatrix } from '../remote/WatchQrMatrix';
import {
  WATCH_PAIR_DIAMETER, WATCH_PAIR_DIGIT_SIZE, WATCH_PAIR_DIGIT_Y, WATCH_PAIR_EYES,
  WATCH_PAIR_GROUP, WATCH_PAIR_RADIUS, WATCH_PAIR_SPACE, WATCH_PAIR_TITLE_SIZE, WATCH_PAIR_TITLE_Y, watchPairDots
} from '../remote/WatchPairDots';

function displayWatchCode(code: string): string {
  return code.slice(0, 4) + ' ' + code.slice(4);
}

const INK = '#051D35';
const EYE = '#044E99';

@ComponentV2
export struct WatchPairCode {
  @Require @Param uri: string;
  @Require @Param code: string;
  @Local private pitch: number = 2.5;
  private canvas: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private ready: boolean = false;

  @Monitor('uri')
  private changed(): void {
    if (this.ready) this.draw();
  }

  private circle(x: number, y: number, radius: number, color: string): void {
    this.canvas.fillStyle = color;
    this.canvas.beginPath();
    this.canvas.arc(x, y, radius, 0, Math.PI * 2);
    this.canvas.fill();
  }

  private draw(): void {
    const ctx = this.canvas;
    const diameter = Math.min(ctx.width, ctx.height);
    if (diameter <= 0) return;
    const p = diameter / WATCH_PAIR_DIAMETER;
    this.pitch = p;
    const dots = watchPairDots(watchQrMatrix(this.uri));
    if (!dots.length) {
      return;
    }
    const cx = ctx.width / 2;
    const cy = ctx.height / 2;
    this.circle(cx, cy, diameter / 2, '#FFFFFF');
    const radius = p * WATCH_PAIR_RADIUS;
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let i = 0; i < dots.length; i += 2) {
      const x = cx + dots[i] * p;
      const y = cy + dots[i + 1] * p;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    for (let i = 0; i < WATCH_PAIR_EYES.length; i += 2) {
      const x = cx + WATCH_PAIR_EYES[i] * p;
      const y = cy + WATCH_PAIR_EYES[i + 1] * p;
      this.circle(x, y, 3.5 * p, EYE);
      this.circle(x, y, 2.5 * p, '#FFFFFF');
      this.circle(x, y, 1.5 * p, EYE);
    }
  }

  @Builder
  digits(group: string, direction: number) {
    Text(group)
      .fontSize(this.pitch * WATCH_PAIR_DIGIT_SIZE).fontWeight(FontWeight.Bold)
      .minFontScale(1).maxFontScale(1).maxLines(1)
      .fontColor(INK).textAlign(TextAlign.Center)
      .width(this.pitch * 26).scale({ x: 0.91, y: 1 })
      .translate({ x: direction * (WATCH_PAIR_GROUP + WATCH_PAIR_SPACE) * this.pitch / 2,
        y: WATCH_PAIR_DIGIT_Y * this.pitch })
  }

  build() {
    Stack() {
      Canvas(this.canvas)
        .id('watch_pair_qr').width('100%').height('100%')
        .onReady(() => { this.ready = true; this.draw(); })
        .onDisAppear(() => { this.ready = false; })
      Text('配对码')
        .fontSize(this.pitch * WATCH_PAIR_TITLE_SIZE).fontWeight(FontWeight.Bold)
        .minFontScale(1).maxFontScale(1).fontColor(INK)
        .translate({ y: this.pitch * WATCH_PAIR_TITLE_Y })
      Stack() {
        this.digits(this.code.slice(0, 4), -1)
        this.digits(this.code.slice(4), 1)
      }
      .id('watch_pair_code').accessibilityText(displayWatchCode(this.code))
    }
    .width('100%').height('100%')
    .accessibilityGroup(true)
    .accessibilityText('配对码 ' + displayWatchCode(this.code))
  }
}
