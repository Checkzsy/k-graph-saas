#!/usr/bin/env python3
"""比较同尺寸 UI 截图；退出码 0 通过、1 超阈值、2 输入或输出错误。"""

import argparse
import base64
import io
import json
import secrets
import sys
from functools import reduce
from pathlib import Path

from PIL import Image, ImageChops


def load(path: Path) -> Image.Image:
    """限制单张截图大小；仅使用首帧的 RGBA 通道，不复制文件元数据。"""
    with Image.open(path) as image:
        if image.width * image.height > 16_000_000:
            raise ValueError("单张截图上限为 1600 万像素")
        pixels = image.convert("RGBA")
    pixels.info.clear()
    return pixels


def compare(left, right, tolerance):
    """任一通道的差值超过容差即计入，包围盒的右、下边界不含在内。"""
    if left.size != right.size:
        raise ValueError(f"截图尺寸不同：{left.size} / {right.size}；请固定同一视口和缩放")
    delta = reduce(ImageChops.lighter, ImageChops.difference(left, right).split())
    mask = delta.point(lambda value: 255 if value > tolerance else 0)
    changed = mask.histogram()[255]
    total = left.width * left.height
    stats = {
        "size": list(left.size),
        "tolerance": tolerance,
        "total_pixels": total,
        "changed_pixels": changed,
        "changed_ratio": changed / total,
        "bbox": mask.getbbox(),
    }
    return stats, mask


def as_data_url(image):
    """内嵌像素，单独分享 HTML 时不暴露原文件名和顺序。"""
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def review_page(images, stats):
    """盲评页不含揭晓映射；本地下载带评审批次的选择，便于事后核对。"""
    pairs = "".join(
        f'<figure><figcaption>{label}</figcaption><a download="{label}.png"><img alt="{label}" src="{url}"></a></figure>'
        for label, url in zip(("A", "B"), map(as_data_url, images), strict=True)
    )
    return f"""<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>k-graph-saas · UI 对比</title>
<style>
body{{margin:2vw;font:16px/1.6 system-ui;color:#17223f;background:#f6f8ff}}
main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:16px}}
figure{{margin:0}}figcaption{{font-weight:700}}img{{width:100%;border-radius:10px}}
button{{cursor:pointer;background:#4142c0;color:white;border:0;padding:10px 18px;border-radius:8px;margin:8px}}
</style>
<h1>界面对比 · {stats["review_id"]}</h1>
<p>像素变化 {stats["changed_ratio"]:.3%}，不代表质量高低。点击截图保存原尺寸图片。</p>
<main>{pairs}</main><p>哪一个界面更易读、操作更清楚？</p>
<button>A</button><button>持平</button><button>B</button><output aria-live="polite"></output>
<script>
for (const link of document.querySelectorAll('figure a')) link.href = link.firstElementChild.src;
for (const button of document.querySelectorAll('button')) button.onclick = () => {{
  const vote = {{review_id:'{stats["review_id"]}', choice:button.textContent}};
  const link = document.createElement('a');
  link.download = 'vote-' + vote.review_id + '.json';
  link.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(vote));
  link.click();
  document.querySelector('output').textContent = '已选择：' + vote.choice;
}};
</script></html>
"""


def main(argv=None):
    """命令行只接受显式指定的本地截图，输出到新目录，避免覆盖输入与旧评审。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--out", required=True, type=Path, help="新建输出目录")
    parser.add_argument("--threshold", type=float, default=0.01, help="允许的变化像素比例，0 到 1（默认 0.01）")
    parser.add_argument("--tolerance", type=int, default=0, help="每个 RGBA 通道的容差，0 到 255")
    parser.add_argument("--blind", action="store_true", help="随机打乱 A/B，映射仅写到 reveal.json")
    args = parser.parse_args(argv)
    if not 0 <= args.threshold <= 1 or not 0 <= args.tolerance <= 255:
        parser.error("threshold 需在 0 到 1 之间，tolerance 需在 0 到 255 之间")
    try:
        images = [load(args.before), load(args.after)]
        stats, mask = compare(*images, args.tolerance)
        stats.update(
            threshold=args.threshold,
            passed=stats["changed_ratio"] <= args.threshold,
            blind=args.blind,
            review_id=secrets.token_hex(6),
        )
        mapping = ["before", "after"]
        if args.blind and secrets.randbelow(2):
            images.reverse()
            mapping.reverse()
        args.out.mkdir(parents=True, exist_ok=False)
        heatmap = Image.new("RGB", mask.size, "#111827")
        heatmap.paste("#fc5377", (0, 0, *mask.size), mask)
        heatmap.save(args.out / "diff.png")
        (args.out / "index.html").write_text(review_page(images, stats), encoding="utf-8")
        reveal = {"review_id": stats["review_id"], "A": mapping[0], "B": mapping[1]}
        for name, value in (("reveal", reveal), ("metrics", stats)):
            (args.out / f"{name}.json").write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(stats))
        return 0 if stats["passed"] else 1
    except (ValueError, OSError, Image.DecompressionBombError) as exc:
        print(f"截图比较失败：{exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
