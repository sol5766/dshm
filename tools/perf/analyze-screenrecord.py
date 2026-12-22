#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
P3 screenrecord 离线帧分析（R199/P3 准备，不连真机、不读设备）。

输入一段 HarmonyOS `screenrecord` 录屏（mp4），抽帧 + 逐帧差分，输出：
  - fps（容器标称 fps / 实际按帧数与时长折算）
  - 帧间隔 p50 / p95 / mean / min / max（ms）
  - 掉帧比例（帧间隔超过标称间隔 × 阈值因子即计为掉帧）
  - 变化帧占比（相邻帧平均绝对差分超过阈值）
  - 扫光可见帧占比（ROI 内高亮像素比例 + 高亮质心位移启发式判定）
  - 总时长（s）

ffmpeg 解析顺序：
  1. 环境变量 `DSHM_FFMPEG_EXE` 指向的二进制；
  2. `imageio_ffmpeg.get_ffmpeg_exe()`（包安装到本地 pylibs 目录，不进系统 site-packages）；
  3. PATH 上的 `ffmpeg`。

纯函数（分位 / 掉帧分类 / 扫光判定）在 `--self-test` 下用合成数组回放；
ffmpeg 可用时再用 lavfi 合成一段 30fps 短片跑端到端自测。

用法（工程根）：
  python tools/perf/analyze-screenrecord.py <video.mp4> [--out report.json]
  python tools/perf/analyze-screenrecord.py <video.mp4> --roi 100,80,300,120 \
      --diff-threshold 6 --bright-threshold 230 --sweep-min-ratio 0.008 \
      --sweep-shift-frac 0.05 --max-width 640 --dropped-factor 1.5
  python tools/perf/analyze-screenrecord.py --self-test

边界：
  - 只读本地文件；不调用 hdc / 不访问设备；
  - 不修改仓库已有文件；产物默认写到 `dist/perf/`；
  - ffmpeg 缺失时给出明确 note，不伪造帧率 / 掉帧结论。
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import datetime
from typing import List, Optional, Tuple

# ---------------------------------------------------------------------------
# pylibs 解析（imageio-ffmpeg / numpy 落在本地目录，不进系统目录）
# ---------------------------------------------------------------------------

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_PYLIBS = os.path.join("D:\\Temp", "dshm-r206-tools", "pylibs")


def _pylib_dirs() -> List[str]:
    dirs: List[str] = []
    env = os.environ.get("DSHM_PYLIBS")
    if env:
        dirs.append(env)
    dirs.append(DEFAULT_PYLIBS)
    dirs.append(os.path.join(REPO_ROOT, "tools", "perf", "_pylibs"))
    return [d for d in dirs if d]


for _d in _pylib_dirs():
    if os.path.isdir(_d) and _d not in sys.path:
        sys.path.insert(0, _d)

try:
    import numpy as np  # type: ignore
except ImportError:  # pragma: no cover - 依赖缺失时走纯 Python 兜底
    np = None  # type: ignore


# ---------------------------------------------------------------------------
# ffmpeg 解析
# ---------------------------------------------------------------------------

def resolve_ffmpeg() -> Optional[str]:
    env = os.environ.get("DSHM_FFMPEG_EXE")
    if env and os.path.exists(env):
        return env
    try:
        import imageio_ffmpeg  # type: ignore
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.exists(exe):
            return exe
    except ImportError:
        pass
    # PATH 兜底
    for candidate in ("ffmpeg",):
        try:
            subprocess.run([candidate, "-version"], capture_output=True, check=False)
            return candidate
        except OSError:
            continue
    return None


_PROBE_DURATION = re.compile(r"Duration:\s*(\d+):(\d+):([\d.]+)")
_PROBE_SIZE = re.compile(r"(?<![\w])(\d{2,5})x(\d{2,5})(?![\w])")
_PROBE_FPS = re.compile(r"([\d.]+)\s*fps")
_SHOWINFO_PTS = re.compile(r"pts_time:([\d.]+)")


def _hms_to_sec(h: str, m: str, s: str) -> float:
    return int(h) * 3600 + int(m) * 60 + float(s)


def probe_video(ffmpeg: str, video: str) -> dict:
    """解析容器时长 / 标称 fps / 尺寸；缺失项给 None，不臆造。"""
    info: dict = {"durationSec": None, "size": None, "nominalFps": None}
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-i", video],
            capture_output=True, text=True, check=False,
        )
        stderr = proc.stderr or ""
    except OSError as exc:
        info["probeError"] = f"ffmpeg 调用失败: {exc}"
        return info

    dur = _PROBE_DURATION.search(stderr)
    if dur:
        info["durationSec"] = round(_hms_to_sec(*dur.groups()), 3)

    video_line = next((ln for ln in stderr.splitlines() if "Video:" in ln), "")
    if video_line:
        size_m = _PROBE_SIZE.search(video_line)
        if size_m:
            info["size"] = [int(size_m.group(1)), int(size_m.group(2))]
        fps_m = _PROBE_FPS.search(video_line)
        if fps_m:
            info["nominalFps"] = float(fps_m.group(1))
    return info


# ---------------------------------------------------------------------------
# 纯函数（自测可直接回放）
# ---------------------------------------------------------------------------

def percentile(values: List[float], q: float) -> float:
    """线性插值分位；空列表返回 0.0。q ∈ [0,1]。"""
    if not values:
        return 0.0
    if np is not None:
        return float(np.percentile(np.asarray(values, dtype=float), q * 100))
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    pos = (len(ordered) - 1) * q
    lo = int(pos)
    hi = min(lo + 1, len(ordered) - 1)
    frac = pos - lo
    return ordered[lo] * (1 - frac) + ordered[hi] * frac


def classify_dropped(interval_ms: float, nominal_interval_ms: float,
                     factor: float) -> bool:
    if nominal_interval_ms <= 0:
        return False
    return interval_ms > nominal_interval_ms * factor


def sweep_detected(prev_bright_ratio: Optional[float], prev_centroid_x: Optional[float],
                   bright_ratio: float, centroid_x: Optional[float],
                   min_ratio: float, shift_frac: float, frame_width: int) -> bool:
    """扫光帧启发式：本帧存在高亮簇，且相对上一帧是新出现或质心横向位移足够大。"""
    if bright_ratio < min_ratio or centroid_x is None:
        return False
    if prev_bright_ratio is None or prev_centroid_x is None:
        return True
    shift = abs(centroid_x - prev_centroid_x)
    return shift >= max(1.0, shift_frac * frame_width)


def first_content_frame_index(luma_means: List[float], threshold: float) -> Optional[int]:
    """首个平均亮度达到阈值的帧索引；全黑/全暗返回 None。"""
    for i, v in enumerate(luma_means):
        if v >= threshold:
            return i
    return None


# ---------------------------------------------------------------------------
# 帧解码与差分
# ---------------------------------------------------------------------------

def _decode_frames(ffmpeg: str, video: str, max_width: int
                   ) -> Tuple[List[bytes], List[float], Tuple[int, int], List[str]]:
    """返回原始帧字节列表、pts 列表(秒)、(宽,高)、备注列表。"""
    notes: List[str] = []
    probe = probe_video(ffmpeg, video)
    size = probe["size"]
    if size is None:
        # 无法读尺寸：交给 ffmpeg 报错；这里先按 320x240 兜底无法解码，直接抛。
        raise ValueError("无法从录屏解析视频尺寸，无法解码")

    src_w, src_h = size
    if src_w > max_width:
        scale_w = max_width
        scale_h = int(round(src_h * max_width / src_w / 2.0) * 2)
    else:
        scale_w, scale_h = src_w, src_h

    vf = f"scale={scale_w}:{scale_h},showinfo"
    cmd = [
        ffmpeg, "-hide_banner", "-i", video,
        "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    # stderr 落临时文件：避免 showinfo 逐帧日志填满管道缓冲区后 ffmpeg 阻塞，
    # 与 stdout 读取形成死锁。
    stderr_tmp = tempfile.TemporaryFile(mode="r+b", suffix=".log")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=stderr_tmp)
    assert proc.stdout is not None
    frame_size = scale_w * scale_h * 3
    frames: List[bytes] = []
    while True:
        chunk = proc.stdout.read(frame_size)
        if not chunk:
            break
        if len(chunk) < frame_size:
            notes.append(f"末帧截断（{len(chunk)}/{frame_size} 字节），已丢弃")
            break
        frames.append(chunk)

    proc.wait()
    stderr_tmp.seek(0)
    stderr = stderr_tmp.read().decode("utf-8", errors="replace")
    stderr_tmp.close()

    pts = [float(m) for m in _SHOWINFO_PTS.findall(stderr)]
    if len(pts) < len(frames):
        notes.append(f"showinfo pts 少于帧数（{len(pts)}/{len(frames)}），缺口用标称 fps 回退")
        if probe["nominalFps"]:
            fallback = 1000.0 / probe["nominalFps"]
            while len(pts) < len(frames):
                pts.append((len(pts)) * fallback / 1000.0)
        else:
            pts = [i / 30.0 for i in range(len(frames))]

    return frames, pts[:len(frames)], (scale_w, scale_h), notes


def _to_array(frame: bytes, width: int, height: int):
    if np is not None:
        return np.frombuffer(frame, dtype=np.uint8).reshape(height, width, 3)
    # 纯 Python 兜底：返回逐像素 (r,g,b) 列表（慢，仅在 numpy 缺失时用）
    px = []
    for i in range(0, len(frame), 3):
        px.append((frame[i], frame[i + 1], frame[i + 2]))
    return px


def analyze_video(video: str, args: argparse.Namespace) -> dict:
    ffmpeg = resolve_ffmpeg()
    report: dict = {
        "tool": "analyze-screenrecord",
        "analyzedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "video": os.path.abspath(video) if video else None,
        "ffmpeg": ffmpeg,
    }
    if ffmpeg is None:
        report["probe"] = None
        report["notes"] = [
            "未找到 ffmpeg：未解析帧率 / 掉帧 / 扫光；可先 `python -m pip install "
            "--target D:\\Temp\\dshm-r206-tools\\pylibs imageio-ffmpeg numpy`"
        ]
        return report

    probe = probe_video(ffmpeg, video)
    report["probe"] = probe

    roi = None
    if args.roi:
        rx, ry, rw, rh = (int(x) for x in args.roi.split(","))
        roi = (rx, ry, rw, rh)

    frames, pts, (width, height), notes = _decode_frames(ffmpeg, video, args.max_width)
    report["notes"] = notes

    # ROI 映射到缩放后坐标
    roi_xywh = None
    if roi and probe["size"]:
        sw, sh = probe["size"]
        sx = width / sw
        sy = height / sh
        rx, ry, rw, rh = roi
        roi_xywh = (
            max(0, int(round(rx * sx))),
            max(0, int(round(ry * sy))),
            min(width, int(round(rw * sx))),
            min(height, int(round(rh * sy))),
        )

    frame_count = len(frames)
    duration = probe["durationSec"]
    if duration is None and pts:
        duration = round(pts[-1], 3)
    actual_fps = round(frame_count / duration, 3) if duration and frame_count else None

    # 帧间隔
    intervals_ms: List[float] = []
    for i in range(1, len(pts)):
        intervals_ms.append(max(0.0, (pts[i] - pts[i - 1]) * 1000.0))

    nominal_interval = None
    if probe["nominalFps"]:
        nominal_interval = 1000.0 / probe["nominalFps"]
    elif intervals_ms:
        nominal_interval = percentile(intervals_ms, 0.5)

    dropped_count = 0
    for iv in intervals_ms:
        if classify_dropped(iv, nominal_interval or 0.0, args.dropped_factor):
            dropped_count += 1

    # 逐帧差分 + 扫光
    diffs: List[float] = []
    sweep_frames = 0
    luma_means: List[float] = []
    prev_arr = None
    prev_bright_ratio: Optional[float] = None
    prev_centroid_x: Optional[float] = None

    for frame in frames:
        arr = _to_array(frame, width, height)
        if np is not None:
            if roi_xywh:
                rx, ry, rw, rh = roi_xywh
                view = arr[ry:ry + rh, rx:rx + rw]
            else:
                view = arr
            # 差分
            if prev_arr is not None:
                diff = float(np.abs(view.astype(np.int16) - prev_arr.astype(np.int16)).mean())
                diffs.append(diff)
            # 亮度 / 高亮
            r = view[:, :, 0].astype(np.float32)
            g = view[:, :, 1].astype(np.float32)
            b = view[:, :, 2].astype(np.float32)
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            bright_mask = luma >= args.bright_threshold
            bright_ratio = float(bright_mask.sum()) / bright_mask.size
            cols = np.arange(view.shape[1])
            if bright_mask.any():
                centroid_x = float((cols * bright_mask).sum() / bright_mask.sum())
            else:
                centroid_x = None
            luma_means.append(float(luma.mean()))
        else:  # 纯 Python 兜底（慢）
            view = arr
            bright_cnt = 0
            col_sum = 0
            luma_sum = 0.0
            if prev_arr is not None:
                diff_acc = 0
                n = len(view)
                for idx, (pr, pg, pb) in enumerate(view):
                    pr0, pg0, pb0 = prev_arr[idx]
                    diff_acc += abs(pr - pr0) + abs(pg - pg0) + abs(pb - pb0)
                diffs.append(diff_acc / n / 3.0)
            px_per_row = width if not roi_xywh else roi_xywh[2]
            for idx, (pr, pg, pb) in enumerate(view):
                luma = 0.299 * pr + 0.587 * pg + 0.114 * pb
                luma_sum += luma
                if luma >= args.bright_threshold:
                    bright_cnt += 1
                    col_sum += idx % px_per_row
            bright_ratio = bright_cnt / len(view) if view else 0.0
            centroid_x = col_sum / bright_cnt if bright_cnt else None
            luma_means.append(luma_sum / len(view) if view else 0.0)

        sweep = sweep_detected(
            prev_bright_ratio, prev_centroid_x, bright_ratio, centroid_x,
            args.sweep_min_ratio, args.sweep_shift_frac,
            roi_xywh[2] if roi_xywh else width,
        )
        if sweep:
            sweep_frames += 1
        prev_arr = arr
        prev_bright_ratio = bright_ratio
        prev_centroid_x = centroid_x

    changed_count = sum(1 for d in diffs if d > args.diff_threshold)

    report["frames"] = {
        "count": frame_count,
        "actualFps": actual_fps,
    }
    report["intervalMs"] = {
        "p50": round(percentile(intervals_ms, 0.50), 3),
        "p95": round(percentile(intervals_ms, 0.95), 3),
        "mean": round(sum(intervals_ms) / len(intervals_ms), 3) if intervals_ms else 0.0,
        "min": round(min(intervals_ms), 3) if intervals_ms else 0.0,
        "max": round(max(intervals_ms), 3) if intervals_ms else 0.0,
    }
    report["dropped"] = {
        "count": dropped_count,
        "ratio": round(dropped_count / len(intervals_ms), 4) if intervals_ms else 0.0,
        "thresholdMs": round(nominal_interval * args.dropped_factor, 3) if nominal_interval else None,
    }
    report["changedFrameRatio"] = (
        round(changed_count / len(diffs), 4) if diffs else 0.0
    )
    report["sweepLight"] = {
        "frameCount": sweep_frames,
        "ratio": round(sweep_frames / frame_count, 4) if frame_count else 0.0,
        "brightThreshold": args.bright_threshold,
        "minRatio": args.sweep_min_ratio,
        "shiftFrac": args.sweep_shift_frac,
    }
    report["roi"] = roi_xywh

    # 首个内容帧：平均亮度越过黑场阈值的首帧；pts 相对录屏起点，对齐 aa start 需结合
    # 录屏启动时刻（measure-cold-start-frames.mjs 记录 startDelayMs）。
    first_content: Optional[dict] = None
    first_idx = first_content_frame_index(luma_means, args.black_threshold_luma)
    if first_idx is not None and first_idx < len(pts):
        first_content = {
            "index": first_idx,
            "ptsSec": round(pts[first_idx], 3),
            "delayMsFromVideoStart": round(pts[first_idx] * 1000),
            "meanLuma": round(luma_means[first_idx], 3),
            "blackThresholdLuma": args.black_threshold_luma
        }
    report["firstContentFrame"] = first_content

    report["thresholds"] = {
        "diffThreshold": args.diff_threshold,
        "droppedFactor": args.dropped_factor,
        "maxWidth": args.max_width,
        "blackThresholdLuma": args.black_threshold_luma,
    }
    return report


# ---------------------------------------------------------------------------
# 自测
# ---------------------------------------------------------------------------

def _self_test() -> int:
    failures: List[str] = []

    def check(name: str, cond: bool) -> None:
        if not cond:
            failures.append(name)

    # 1. 分位纯函数
    vals = [10.0, 20.0, 30.0, 40.0, 50.0]
    check("p50 中位数", abs(percentile(vals, 0.5) - 30.0) < 1e-9)
    check("p95 接近最大值", abs(percentile(vals, 0.95) - 48.0) < 1e-9)
    check("空列表分位为 0", percentile([], 0.5) == 0.0)

    # 2. 掉帧分类
    check("间隔超阈值判掉帧", classify_dropped(60.0, 33.3, 1.5))
    check("间隔正常不掉帧", not classify_dropped(33.0, 33.3, 1.5))
    check("无标称间隔不掉帧", not classify_dropped(100.0, 0.0, 1.5))

    # 3. 扫光判定
    check("新出现高亮簇算扫光", sweep_detected(None, None, 0.05, 100.0, 0.01, 0.05, 320))
    check("质心未位移不算扫光", not sweep_detected(0.05, 100.0, 0.05, 100.0, 0.01, 0.05, 320))
    check("质心位移足够大算扫光", sweep_detected(0.05, 100.0, 0.05, 200.0, 0.01, 0.05, 320))
    check("高亮比例不足不算扫光", not sweep_detected(None, None, 0.002, 100.0, 0.01, 0.05, 320))

    # 3b. 首个内容帧索引：全暗返回 None，越过阈值取首帧
    check("全暗首帧为 None", first_content_frame_index([2.0, 5.0, 10.0], 18.0) is None)
    check("首个越阈帧索引", first_content_frame_index([2.0, 5.0, 20.0, 30.0], 18.0) == 2)

    # 4. ffmpeg 端到端：合成短片并分析
    ffmpeg = resolve_ffmpeg()
    if ffmpeg is None:
        print("注意：未找到 ffmpeg，端到端短片自测跳过（纯函数已通过）。")
    else:
        with tempfile.TemporaryDirectory() as tmp:
            clip = os.path.join(tmp, "selftest.mp4")
            synth = subprocess.run(
                [ffmpeg, "-hide_banner", "-f", "lavfi",
                 "-i", "testsrc2=size=320x240:rate=30:duration=2",
                 "-pix_fmt", "yuv420p", "-y", clip],
                capture_output=True, text=True, check=False,
            )
            if synth.returncode != 0 or not os.path.exists(clip):
                failures.append("ffmpeg lavfi 合成短片失败")
            else:
                args = argparse.Namespace(
                    roi=None, diff_threshold=6, bright_threshold=230,
                    sweep_min_ratio=0.008, sweep_shift_frac=0.05,
                    max_width=320, dropped_factor=1.5,
                    black_threshold_luma=18.0, start_epoch_ms=None,
                )
                report = analyze_video(clip, args)
                check("端到端帧数 ≥ 50", report["frames"]["count"] >= 50)
                check("端到端标称 fps ≈ 30",
                      report["probe"]["nominalFps"] is not None and
                      abs(report["probe"]["nominalFps"] - 30.0) < 1.0)
                check("端到端 p50 间隔在 20–50ms",
                      20.0 <= report["intervalMs"]["p50"] <= 50.0)
                check("端到端掉帧比例 < 0.2", report["dropped"]["ratio"] < 0.2)
                check("扫光占比落在 [0,1]",
                      0.0 <= report["sweepLight"]["ratio"] <= 1.0)
                check("实际 fps 有值", report["frames"]["actualFps"] is not None)

    if failures:
        print(f"自检失败：{len(failures)} 项未通过：")
        for f in failures:
            print(f"  ✗ {f}")
        return 3
    print("自检通过：分位 / 掉帧分类 / 扫光判定" +
          (" / ffmpeg 端到端短片" if ffmpeg else "（ffmpeg 缺失，端到端跳过）") + " 全部通过。")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="P3 screenrecord 离线帧分析")
    parser.add_argument("video", nargs="?", help="录屏 mp4 路径")
    parser.add_argument("--out", help="JSON 报告输出路径（默认 dist/perf/analyze-screenrecord-<时间戳>.json）")
    parser.add_argument("--roi", help="ROI：x,y,w,h（原始视频坐标）")
    parser.add_argument("--diff-threshold", type=float, default=6.0,
                        help="相邻帧平均绝对差分判变化阈值（0–255，默认 6）")
    parser.add_argument("--bright-threshold", type=float, default=230.0,
                        help="扫光高亮亮度阈值（luma 0–255，默认 230）")
    parser.add_argument("--sweep-min-ratio", type=float, default=0.008,
                        help="扫光高亮像素最小占比（默认 0.008）")
    parser.add_argument("--sweep-shift-frac", type=float, default=0.05,
                        help="扫光质心最小位移（帧宽比例，默认 0.05）")
    parser.add_argument("--max-width", type=int, default=640,
                        help="抽帧缩放最大宽度（限制内存，默认 640）")
    parser.add_argument("--dropped-factor", type=float, default=1.5,
                        help="掉帧判定：标称间隔 × 因子（默认 1.5）")
    parser.add_argument("--black-threshold-luma", type=float, default=18.0,
                        help="首个内容帧平均亮度阈值（luma 0–255，默认 18）")
    parser.add_argument("--start-epoch-ms", type=float, default=None,
                        help="aa start 的 epoch 毫秒（仅记录对齐参考；首帧延迟仍以录屏起点 pts 为准）")
    parser.add_argument("--self-test", action="store_true", help="运行纯函数 + 端到端自测")
    args = parser.parse_args()

    if args.self_test:
        return _self_test()

    if not args.video:
        parser.error("缺少录屏视频路径（或使用 --self-test）")

    report = analyze_video(args.video, args)

    if args.out:
        out_path = args.out
    else:
        stamp = datetime.datetime.now().isoformat(timespec="seconds").replace(":", "-")
        out_dir = os.path.join(REPO_ROOT, "dist", "perf")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, f"analyze-screenrecord-{stamp}.json")

    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)

    print(f"分析完成：{out_path}")
    if report.get("frames"):
        print(f"帧数={report['frames']['count']} 实际fps={report['frames']['actualFps']} "
              f"p50={report['intervalMs']['p50']}ms p95={report['intervalMs']['p95']}ms "
              f"掉帧={report['dropped']['ratio']} 扫光占比={report['sweepLight']['ratio']}")
    else:
        print("未产出帧数据：" + "; ".join(report.get("notes", [])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
