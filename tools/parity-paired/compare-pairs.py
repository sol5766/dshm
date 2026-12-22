#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
P1.2 对照口径：原版 WebUI fixture 与原生真机截图的离线裁剪 / 对齐 / 差异对比工具。

用途
----
按“app-only 边界”裁剪两侧截图，把同比例画面归一到同一画布，产出：
  - 左右并排配对图（pair.png）
  - 放大差异图（diff.png，超阈值像素红色遮罩）
  - 每对指标 JSON（metrics.json）与总清单（manifest.json）

本工具只做离线几何 / 像素对照，不连接真机、不读取运行时状态；
像素差异不构成原生一致性结论，真机配对仍需按 parity-paired-device-plan.md 复拍。

口径（与 docs/parity-paired-baseline.md、docs/parity-paired-device-plan.md 对齐）
---------------------------------------------------------------------------
- 原版 fixture 视口：tablet-qapair 2090×1394、narrow 320×640、wide 768×640。
- 真机全屏截图空间：3120×2080（uitest screenCap / snapshot_display）。
- 应用窗口布局根 bounds：0,0,2612,1658（设备 px，app-only 边界）。
  现有真机截图多为含 OS 桌面 / 任务栏的全屏帧；边界矩形默认按应用布局根裁剪，
  若帧内应用窗口原点与帧原点不一致，需在 pairs 清单里用 nativeCrop 显式给出
  帧坐标矩形，或在真机侧用窗口级截图重采（见报告“待补拍”清单）。

通用参数
--------
--pairs <pairs.json>   配对清单（结构见下）。
--out <dir>            输出根目录（默认 dist/acceptance/20261222-p1-2-compare）。
--native-crop X0,Y0,X1,Y1   原生侧默认裁剪矩形（设备 px），默认 0,0,2612,1658。
--webui-crop X0,Y0,X1,Y1    WebUI 侧默认裁剪矩形，默认整图。
--target-width <px>    归一化公共宽度（默认 1045）。
--align fit|stretch    fit：保比例后纵向居中补边；stretch：拉到同一高宽（默认 fit）。
--diff-threshold <0-255>    差异灰度阈值（默认 18）。
--diff-amplify <n>    差异放大倍数（默认 3）。
--self-test           合成图自检：同图零差异、移位图检出差异，不触碰真机。

pairs.json 结构
--------------
{
  "defaults": {"nativeCrop": [0,0,2612,1658], "webuiCrop": null},
  "pairs": [
    {
      "id": "g3-settings-general-01",
      "group": "g3",
      "screen": "g3-settings-general",
      "webui": "<fixture png 绝对路径>",
      "native": "<device png 绝对路径>",
      "webuiCrop": null,            // 可选，覆盖默认
      "nativeCrop": null,           // 可选，帧坐标矩形
      "status": "ok",               // ok | not-shot | blocked
      "modality": "pointer",        // pointer | keyboard | touch
      "note": "人工备注"
    }
  ]
}

退出码：0 成功；1 参数 / 输入错误；2 自检失败。
"""

import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timezone

from PIL import Image, ImageDraw, ImageFont, ImageChops

NEUTRAL = (235, 235, 235)
DIFF_RED = (236, 19, 19)
LABEL_BG = (24, 24, 28)
LABEL_FG = (255, 255, 255)


def parse_rect(text):
    """把 'x0,y0,x1,y1' 解析为整数四元组；空值返回 None。"""
    if text is None or text == "":
        return None
    parts = [p.strip() for p in text.split(",")]
    if len(parts) != 4:
        raise ValueError("裁剪矩形须为 X0,Y0,X1,Y1：%r" % text)
    return [int(p) for p in parts]


def clamp_rect(rect, width, height):
    x0, y0, x1, y1 = rect
    x0 = max(0, min(x0, width))
    y0 = max(0, min(y0, height))
    x1 = max(0, min(x1, width))
    y1 = max(0, min(y1, height))
    if x1 <= x0 or y1 <= y0:
        raise ValueError("裁剪矩形面积为零：%r" % rect)
    return [x0, y0, x1, y1]


def crop_image(img, rect):
    if rect is None:
        return img.copy(), [0, 0, img.width, img.height]
    rect = clamp_rect(rect, img.width, img.height)
    return img.crop(tuple(rect)), rect


def normalize(img, target_width, common_height, align):
    """归一化到目标宽度；返回 (画布图, 实际宽高)。"""
    scale = target_width / img.width
    new_w = target_width
    new_h = max(1, round(img.height * scale))
    resized = img.resize((new_w, new_h), Image.LANCZOS)
    if align == "stretch":
        resized = resized.resize((target_width, common_height), Image.LANCZOS)
        return resized, (target_width, common_height)
    canvas = Image.new("RGB", (target_width, common_height), NEUTRAL)
    y = (common_height - new_h) // 2
    canvas.paste(resized, (0, max(0, y)))
    return canvas, (target_width, common_height)


def histogram_stats(gray, threshold):
    """由 PIL 灰度图直方图算均值 / 分位 / 最大值 / 超阈值占比。"""
    hist = gray.histogram()
    total = gray.width * gray.height
    mean = sum(i * c for i, c in enumerate(hist)) / total
    cumulative = 0
    p50 = p95 = max_v = 0
    over = 0
    for i, c in enumerate(hist):
        if c:
            max_v = i
            cumulative += c
            if p50 == 0 and cumulative >= total * 0.5:
                p50 = i
            if p95 == 0 and cumulative >= total * 0.95:
                p95 = i
        if i > threshold:
            over += c
    return {
        "mean": round(mean, 3),
        "p50": p50,
        "p95": p95,
        "max": max_v,
        "pixelsOverThreshold": over,
        "shareOverThreshold": round(over / total, 5),
    }


def diff_pair(webui_norm, native_norm, threshold, amplify):
    raw = ImageChops.difference(webui_norm, native_norm)
    gray = raw.convert("L")
    mask = gray.point(lambda v: 255 if v > threshold else 0, mode="L")
    amplified = raw.point(lambda v: min(255, v * amplify))
    stats = histogram_stats(gray, threshold)
    bbox = mask.getbbox()
    red = Image.new("RGB", raw.size, DIFF_RED)
    diff = Image.composite(red, amplified, mask)
    return diff, stats, bbox


def load_rgb(path):
    with Image.open(path) as im:
        return im.convert("RGB")


def draw_label(canvas, text, x, y):
    d = ImageDraw.Draw(canvas)
    d.rectangle([x, y, x + 360, y + 26], fill=LABEL_BG)
    d.text((x + 8, y + 6), text, fill=LABEL_FG)


def heuristic_verdict(stats, threshold):
    share = stats["shareOverThreshold"]
    mean = stats["mean"]
    if share < 0.01 and mean < 6:
        return "likely-match"
    if share < 0.10:
        return "partial-diff"
    return "diff-or-state-mismatch"


def process_pair(entry, defaults, out_root, target_width, align, threshold, amplify):
    pair_id = entry["id"]
    pair_dir = os.path.join(out_root, "pairs", pair_id)
    os.makedirs(pair_dir, exist_ok=True)

    webui_path = entry["webui"]
    native_path = entry["native"]
    result = {
        "id": pair_id,
        "group": entry.get("group", ""),
        "screen": entry.get("screen", ""),
        "status": entry.get("status", "ok"),
        "modality": entry.get("modality", ""),
        "note": entry.get("note", ""),
        "inputs": {"webui": webui_path, "native": native_path},
        "outputs": {},
        "metrics": None,
        "verdict": None,
    }

    if result["status"] != "ok":
        result["outputs"]["note"] = "状态为 %s，未做像素配对" % result["status"]
        return result, pair_dir

    webui_img = load_rgb(webui_path)
    native_img = load_rgb(native_path)
    webui_crop_rect = entry.get("webuiCrop") or defaults.get("webuiCrop")
    native_crop_rect = entry.get("nativeCrop") or defaults.get("nativeCrop")

    webui_crop, webui_rect = crop_image(webui_img, webui_crop_rect)
    native_crop, native_rect = crop_image(native_img, native_crop_rect)

    webui_crop.save(os.path.join(pair_dir, "webui-crop.png"))
    native_crop.save(os.path.join(pair_dir, "native-crop.png"))

    common_h = max(webui_crop.height, native_crop.height)
    # 归一化到公共宽度后按各自比例定高，取最大高为画布高。
    w_scale = target_width / webui_crop.width
    n_scale = target_width / native_crop.width
    common_h = max(round(webui_crop.height * w_scale), round(native_crop.height * n_scale))

    webui_norm, w_size = normalize(webui_crop, target_width, common_h, align)
    native_norm, n_size = normalize(native_crop, target_width, common_h, align)

    # 并排配对图
    gap = 24
    label_h = 34
    pair_w = target_width * 2 + gap
    pair_h = common_h + label_h
    pair = Image.new("RGB", (pair_w, pair_h), NEUTRAL)
    draw_label(pair, "WebUI fixture: " + os.path.basename(webui_path), 8, 4)
    draw_label(pair, "Native device: " + os.path.basename(native_path), target_width + gap + 8, 4)
    pair.paste(webui_norm, (0, label_h))
    pair.paste(native_norm, (target_width + gap, label_h))
    pair.save(os.path.join(pair_dir, "pair.png"))

    diff_img, stats, bbox = diff_pair(webui_norm, native_norm, threshold, amplify)
    diff_img.save(os.path.join(pair_dir, "diff.png"))

    result["outputs"] = {
        "webuiCrop": "pairs/%s/webui-crop.png" % pair_id,
        "nativeCrop": "pairs/%s/native-crop.png" % pair_id,
        "pair": "pairs/%s/pair.png" % pair_id,
        "diff": "pairs/%s/diff.png" % pair_id,
    }
    result["metrics"] = {
        "webuiRawSize": list(webui_img.size),
        "nativeRawSize": list(native_img.size),
        "webuiCropRect": webui_rect,
        "nativeCropRect": native_rect,
        "normalizedSize": list(w_size),
        "diffThreshold": threshold,
        "diffAmplify": amplify,
        "diffBBox": list(bbox) if bbox else None,
        "diff": stats,
    }
    result["verdict"] = heuristic_verdict(stats, threshold)
    return result, pair_dir


def write_metrics(result, pair_dir):
    with open(os.path.join(pair_dir, "metrics.json"), "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)


def self_test():
    """合成自检：同图零差异；移位图应检出超阈值像素。"""
    tmp = tempfile.mkdtemp(prefix="p12-compare-selftest-")
    base = Image.new("RGB", (320, 240), (255, 255, 255))
    d = ImageDraw.Draw(base)
    d.rectangle([40, 40, 160, 120], fill=(30, 30, 30))
    d.text((50, 150), "selftest", fill=(0, 0, 0))

    same_native = base.copy()
    shifted = Image.new("RGB", (320, 240), (255, 255, 255))
    shifted.paste(base, (24, 16))

    webui_path = os.path.join(tmp, "webui.png")
    same_path = os.path.join(tmp, "native-same.png")
    shift_path = os.path.join(tmp, "native-shift.png")
    base.save(webui_path)
    same_native.save(same_path)
    shifted.save(shift_path)

    defaults = {"nativeCrop": None, "webuiCrop": None}
    r1, _ = process_pair(
        {"id": "same", "webui": webui_path, "native": same_path, "status": "ok"},
        defaults, tmp, 320, "fit", 18, 3)
    r2, _ = process_pair(
        {"id": "shift", "webui": webui_path, "native": shift_path, "status": "ok"},
        defaults, tmp, 320, "fit", 18, 3)

    same_share = r1["metrics"]["diff"]["shareOverThreshold"]
    shift_share = r2["metrics"]["diff"]["shareOverThreshold"]
    if same_share > 0.001:
        raise SystemExit("自检失败：同图差异占比 %.4f 过高" % same_share)
    if shift_share <= 0.01:
        raise SystemExit("自检失败：移位图未检出差异（share=%.4f）" % shift_share)
    print("self-test OK: same share=%.5f, shifted share=%.5f" % (same_share, shift_share))


def main():
    ap = argparse.ArgumentParser(description="P1.2 WebUI fixture / 原生截图离线对照工具")
    ap.add_argument("--pairs", help="配对清单 JSON 路径")
    ap.add_argument("--out", default="dist/acceptance/20261222-p1-2-compare")
    ap.add_argument("--native-crop", default="0,0,2612,1658")
    ap.add_argument("--webui-crop", default="")
    ap.add_argument("--target-width", type=int, default=1045)
    ap.add_argument("--align", choices=["fit", "stretch"], default="fit")
    ap.add_argument("--diff-threshold", type=int, default=18)
    ap.add_argument("--diff-amplify", type=int, default=3)
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()

    if args.self_test:
        self_test()
        return 0

    if not args.pairs:
        ap.error("需要 --pairs <pairs.json>（或 --self-test）")

    with open(args.pairs, encoding="utf-8") as f:
        pairs_doc = json.load(f)

    defaults = pairs_doc.get("defaults", {})
    defaults.setdefault("nativeCrop", parse_rect(args.native_crop))
    defaults.setdefault("webuiCrop", parse_rect(args.webui_crop))

    out_root = args.out
    os.makedirs(out_root, exist_ok=True)

    results = []
    for entry in pairs_doc["pairs"]:
        result, pair_dir = process_pair(
            entry, defaults, out_root, args.target_width, args.align,
            args.diff_threshold, args.diff_amplify)
        write_metrics(result, pair_dir)
        results.append(result)

    caliber = {
        "webuiViewports": {"tablet-qapair": [2090, 1394], "narrow": [320, 640], "wide": [768, 640]},
        "deviceFrameSize": [3120, 2080],
        "appWindowLayoutRect": [0, 0, 2612, 1658],
    }
    caliber.update(pairs_doc.get("caliber", {}) or {})

    manifest = {
        "tool": "tools/parity-paired/compare-pairs.py",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "mode": "offline",
        "note": "离线几何/像素对照；不构成原生一致性结论，真机配对待复拍。",
        "caliber": caliber,
        "defaults": {
            "nativeCrop": defaults.get("nativeCrop"),
            "webuiCrop": defaults.get("webuiCrop"),
            "targetWidth": args.target_width,
            "align": args.align,
            "diffThreshold": args.diff_threshold,
            "diffAmplify": args.diff_amplify,
        },
        "pairCount": len(results),
        "pairs": [
            {
                "id": r["id"], "group": r["group"], "screen": r["screen"],
                "status": r["status"], "modality": r["modality"],
                "inputs": r["inputs"], "outputs": r["outputs"],
                "verdict": r["verdict"],
                "diff": r["metrics"]["diff"] if r["metrics"] else None,
                "note": r["note"],
            }
            for r in results
        ],
    }
    with open(os.path.join(out_root, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    ok = sum(1 for r in results if r["status"] == "ok")
    print("pairs=%d ok=%d outputs=%s" % (len(results), ok, out_root))
    return 0


if __name__ == "__main__":
    sys.exit(main())
