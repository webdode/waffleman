#!/usr/bin/env python3
"""
Batch-convert images inside images/ (JPG/PNG) into .webp format.

Requires either:
  - Pillow:  pip3 install pillow
  - OR cwebp (WebP CLI): brew install webp

Usage (from project root):
  python3 tools/convert-to-webp.py
  python3 tools/convert-to-webp.py --delete-originals
"""
import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "images"
EXTS = {".jpg", ".jpeg", ".png"}


def convert_with_pillow(src: Path, dst: Path, max_width: int, quality: int) -> None:
    from PIL import Image, ImageOps

    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
        else:
            im = im.convert("RGB")
        if max_width > 0 and im.width > max_width:
            new_h = round(im.height * max_width / im.width)
            im = im.resize((max_width, new_h), Image.Resampling.LANCZOS)
        im.save(dst, "WEBP", quality=quality, method=6)


def convert_with_cwebp(src: Path, dst: Path, max_width: int, quality: int) -> None:
    cmd = ["cwebp", "-q", str(quality), "-mt"]
    if max_width > 0:
        cmd += ["-resize", str(max_width), "0"]
    cmd += [str(src), "-o", str(dst)]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert photos in images/ to WebP.")
    parser.add_argument("--quality", type=int, default=82, help="WebP quality 1-100 (default: 82)")
    parser.add_argument("--max-width", type=int, default=1200, help="Max width in px, 0 = keep original (default: 1200)")
    parser.add_argument("--delete-originals", action="store_true", help="Remove original JPG/PNG after converting")
    args = parser.parse_args()

    has_pillow = False
    try:
        import PIL  # noqa: F401
        has_pillow = True
    except ImportError:
        pass
    has_cwebp = shutil.which("cwebp") is not None

    if not has_pillow and not has_cwebp:
        print(
            "❌ Neither Pillow nor cwebp is installed.\n"
            "   Install one of them:\n"
            "     pip3 install pillow\n"
            "   OR open tools/webp-converter.html in your browser (zero install!)."
        )
        sys.exit(1)

    if not IMG_DIR.exists():
        print(f"Folder {IMG_DIR} belum ada.")
        return

    files = [p for p in IMG_DIR.rglob("*") if p.is_file() and p.suffix.lower() in EXTS]
    if not files:
        print("Tidak ada file JPG/PNG baru di folder images/.")
        return

    converted = 0
    for src in files:
        dst = src.with_suffix(".webp")
        if has_pillow:
            convert_with_pillow(src, dst, args.max_width, args.quality)
        else:
            convert_with_cwebp(src, dst, args.max_width, args.quality)
        orig_kb = src.stat().st_size / 1024
        new_kb = dst.stat().st_size / 1024
        print(f"✅ {src.relative_to(ROOT)} → {dst.name} ({orig_kb:.1f} KB → {new_kb:.1f} KB)")
        converted += 1
        if args.delete_originals:
            src.unlink()

    print(f"\nSelesai: {converted} foto dikonversi ke .webp")


if __name__ == "__main__":
    main()
