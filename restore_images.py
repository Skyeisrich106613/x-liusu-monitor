#!/usr/bin/env python3
"""把 icons/ 里的 .b64 文本还原成原来的 PNG 图片，并恢复原来的 manifest.json。"""

import base64
from pathlib import Path

icons = Path(__file__).resolve().parent / "icons"
for src in sorted(icons.glob("*.png.b64")):
    dst = src.with_suffix("")
    dst.write_bytes(base64.b64decode(src.read_text()))
    print("已生成", dst.relative_to(icons.parent))
root = icons.parent
(root / "manifest.json").write_bytes((root / "manifest.original.json").read_bytes())
print("已恢复 manifest.json")
