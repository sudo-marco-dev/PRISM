#!/usr/bin/env python3
"""Generate reproducible PRISM PWA PNG icons and optional WebP map siblings.

Icons derive directly from PrismLogoMark in apps/web/src/pages/AuthGatePage.tsx:
  viewBox 0 0 28 28 on #08090a canvas with #d4ff3b acid-lime prism mark.

Usage:
  python3 tools/pwa/generate_pwa_assets.py              # generate icons only
  python3 tools/pwa/generate_pwa_assets.py --webp-maps  # also emit .webp siblings
"""

from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "apps" / "web" / "public"
ICONS_DIR = PUBLIC / "icons"
MAPS_DIR = PUBLIC / "maps"

BG_HEX = (8, 9, 10, 255)          # #08090a canvas
SURFACE_HEX = (16, 18, 20, 255)   # #101214 surface
BONE_HEX = (244, 245, 247, 255)   # #f4f5f7 upper crown / primary ink
INK2_HEX = (160, 166, 178, 255)   # #a0a6b2 secondary ink
INK3_HEX = (133, 141, 158, 255)   # #858d9e accessible muted ink
SLATE_HEX = (156, 164, 180, 255)  # #9ca4b4 lower base
LIME_HEX = (212, 255, 59, 255)    # #d4ff3b bent refraction beam
ROSE_HEX = (251, 113, 133, 255)   # #fb7185 opponent marker


def _draw_snells_core(
    draw: ImageDraw.ImageDraw,
    ox: float,
    oy: float,
    mark_box: float,
) -> None:
    """Draw the exact Snell's Core 3-path refraction mark inside a square box."""
    s = mark_box / 64.0

    def pt(x: float, y: float) -> tuple[float, float]:
        return (ox + x * s, oy + y * s)

    crown = [pt(32, 10), pt(19.6, 32.5), pt(30.8, 32.5), pt(41.8, 27.8)]
    base = [pt(14.3, 42.2), pt(10, 50), pt(54, 50), pt(46.3, 36.0), pt(32.4, 42.2)]
    beam = [pt(6, 35.4), pt(31.0, 35.4), pt(57.5, 23.6), pt(57.5, 27.9), pt(31.9, 39.3), pt(6, 39.3)]

    draw.polygon(crown, fill=BONE_HEX)
    draw.polygon(base, fill=SLATE_HEX)
    draw.polygon(beam, fill=LIME_HEX)


def _load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in candidates:
        p = Path(path)
        if p.exists():
            return ImageFont.truetype(str(p), size=size)
    return ImageFont.load_default()


def render_prism_icon(size: int, mark_ratio: float = 0.72, rounded_bg: bool = False) -> Image.Image:
    """Render Snell's Core PRISM mark supersampled at 4x and Lanczos-downsampled for crisp edges."""
    scale = 4
    hi = size * scale
    img = Image.new("RGBA", (hi, hi), BG_HEX)
    overlay = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # Optional subtle hairline frame (kept off by default so OS masks never double-frame)
    if rounded_bg:
        pad = int(hi * 0.06)
        r = int(hi * 0.16)
        draw.rounded_rectangle(
            [pad, pad, hi - pad, hi - pad],
            radius=r,
            outline=(212, 255, 59, 54),
            width=max(2, int(hi * 0.008)),
        )

    mark_box = hi * mark_ratio
    ox = (hi - mark_box) / 2.0
    oy = (hi - mark_box) / 2.0 + hi * 0.015  # subtle optical balance for triangle base
    _draw_snells_core(draw, ox, oy, mark_box)

    out = Image.alpha_composite(img, overlay).convert("RGB")
    return out.resize((size, size), Image.Resampling.LANCZOS)


def generate_og_image() -> tuple[Path, tuple[int, int], int]:
    """Generate crisp 1200x630 Obsidian Zero + Snell's Core Open Graph card (supersampled 2x)."""
    w, h = 1200, 630
    scale = 2
    hi_w, hi_h = w * scale, h * scale
    img = Image.new("RGBA", (hi_w, hi_h), BG_HEX)

    # Quiet calibration grid across background (alpha-composited properly)
    grid_layer = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grid_layer)
    grid = 64 * scale
    for x in range(0, hi_w, grid):
        gdraw.line([(x, 0), (x, hi_h)], fill=(244, 245, 247, 10), width=scale)
    for y in range(0, hi_h, grid):
        gdraw.line([(0, y), (hi_w, y)], fill=(244, 245, 247, 10), width=scale)
    img = Image.alpha_composite(img, grid_layer)

    # Right-side tactical replay schematic card (alpha-composited cleanly)
    card_layer = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    cdraw = ImageDraw.Draw(card_layer)
    card_x0, card_y0 = 738 * scale, 102 * scale
    card_x1, card_y1 = 1124 * scale, 528 * scale
    cdraw.rounded_rectangle(
        [card_x0, card_y0, card_x1, card_y1],
        radius=12 * scale,
        fill=SURFACE_HEX,
        outline=(244, 245, 247, 32),
        width=1 * scale,
    )
    cdraw.line(
        [(card_x0 + 20 * scale, card_y0 + 44 * scale), (card_x1 - 20 * scale, card_y0 + 44 * scale)],
        fill=(244, 245, 247, 22),
        width=scale,
    )
    cx = (card_x0 + card_x1) // 2
    cy = (card_y0 + card_y1) // 2 + 20 * scale
    for rr in (74, 128, 168):
        r = rr * scale
        cdraw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(244, 245, 247, 18), width=scale)
    cdraw.rectangle(
        [cx - 118 * scale, cy - 92 * scale, cx + 118 * scale, cy + 92 * scale],
        outline=(244, 245, 247, 28),
        width=1 * scale,
    )
    cdraw.rectangle(
        [cx - 44 * scale, cy - 38 * scale, cx + 44 * scale, cy + 38 * scale],
        fill=(212, 255, 59, 34),
        outline=(212, 255, 59, 165),
        width=2 * scale,
    )
    us_path = [
        (cx - 128 * scale, cy + 74 * scale),
        (cx - 72 * scale, cy + 28 * scale),
        (cx - 18 * scale, cy - 6 * scale),
    ]
    opp_path = [
        (cx + 128 * scale, cy - 72 * scale),
        (cx + 76 * scale, cy - 28 * scale),
        (cx + 28 * scale, cy + 8 * scale),
    ]
    cdraw.line(us_path, fill=(212, 255, 59, 140), width=2 * scale)
    cdraw.line(opp_path, fill=(251, 113, 133, 140), width=2 * scale)
    us_offsets = [(-18, -6), (-68, 22), (-102, -46), (-38, 72), (16, -68)]
    opp_offsets = [(28, 8), (78, -24), (104, 52), (48, -78), (12, 82)]
    for ox_i, oy_i in us_offsets:
        px, py = cx + ox_i * scale, cy + oy_i * scale
        cdraw.ellipse([px - 7 * scale, py - 7 * scale, px + 7 * scale, py + 7 * scale], fill=LIME_HEX, outline=BG_HEX, width=2 * scale)
    for ox_i, oy_i in opp_offsets:
        px, py = cx + ox_i * scale, cy + oy_i * scale
        cdraw.ellipse([px - 7 * scale, py - 7 * scale, px + 7 * scale, py + 7 * scale], fill=ROSE_HEX, outline=BG_HEX, width=2 * scale)
    img = Image.alpha_composite(img, card_layer)

    draw = ImageDraw.Draw(img)
    sans_bold = _load_font(
        [
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ],
        88 * scale,
    )
    sans_sub = _load_font(
        [
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ],
        28 * scale,
    )
    mono_md = _load_font(
        [
            "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        ],
        19 * scale,
    )
    mono_sm = _load_font(
        [
            "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
        ],
        15 * scale,
    )

    draw.text((card_x0 + 22 * scale, card_y0 + 16 * scale), "2D Replay", font=mono_sm, fill=BONE_HEX)
    draw.text((card_x1 - 102 * scale, card_y0 + 16 * scale), "150 - 120", font=mono_sm, fill=LIME_HEX)
    draw.text((cx - 9 * scale, cy - 8 * scale), "P2", font=mono_sm, fill=LIME_HEX)

    # Left-side editorial brand lockup: Snell's Core + lowercase prism
    left_x = 84 * scale
    _draw_snells_core(draw, left_x - 8 * scale, 148 * scale, 96 * scale)
    draw.text((left_x + 106 * scale, 149 * scale), "prism", font=sans_bold, fill=BONE_HEX)

    # Subtitle & calm two-line value statement
    draw.text((left_x, 268 * scale), "Packet Replay Intel & Scrim Metrics", font=mono_md, fill=LIME_HEX)
    draw.text(
        (left_x, 328 * scale),
        "Turn Garena and Global .bin replays into\n2D reviews, tendencies, and debriefs.",
        font=sans_sub,
        fill=INK2_HEX,
        spacing=12 * scale,
    )

    # Quiet bottom hairline + domain
    hr_layer = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    ImageDraw.Draw(hr_layer).line([(left_x, 514 * scale), (682 * scale, 514 * scale)], fill=(244, 245, 247, 26), width=scale)
    img = Image.alpha_composite(img, hr_layer)
    draw = ImageDraw.Draw(img)
    draw.text((left_x, 534 * scale), "prism-codm.vercel.app", font=mono_md, fill=INK3_HEX)
    draw.text((left_x + 318 * scale, 534 * scale), "Built for CODM teams", font=mono_md, fill=INK3_HEX)

    out_path = PUBLIC / "og-image.png"
    out = img.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
    out.save(out_path, format="PNG", optimize=True)
    return out_path, out.size, out_path.stat().st_size


def generate_icons() -> list[tuple[Path, tuple[int, int], int]]:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    targets = [
        (PUBLIC / "apple-touch-icon.png", 180, 0.64, False),
        # Remove baked border on any-purpose icons so OS masks never double-frame or clip strokes
        (ICONS_DIR / "icon-192.png", 192, 0.68, False),
        (ICONS_DIR / "icon-512.png", 512, 0.68, False),
        # Scale maskable Snell's Core to 0.62 inside 80% safe circle for balanced Android launcher presence
        (ICONS_DIR / "icon-maskable-512.png", 512, 0.62, False),
    ]
    results = []
    for path, size, ratio, frame in targets:
        im = render_prism_icon(size, mark_ratio=ratio, rounded_bg=frame)
        im.save(path, format="PNG", optimize=True)
        results.append((path, im.size, path.stat().st_size))
    return results


def generate_webp_maps(quality: int = 82) -> tuple[int, int, int]:
    """Emit sibling .webp files under maps/{ingame,tactical,v1}/ without modifying .png."""
    count = 0
    total_png = 0
    total_webp = 0
    for sub in ("ingame", "tactical", "v1"):
        folder = MAPS_DIR / sub
        if not folder.exists():
            continue
        for png_path in sorted(folder.glob("*.png")):
            webp_path = png_path.with_suffix(".webp")
            png_bytes = png_path.stat().st_size
            with Image.open(png_path) as im:
                mode = "RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"
                im.convert(mode).save(webp_path, format="WEBP", quality=quality, method=4)
            webp_bytes = webp_path.stat().st_size
            count += 1
            total_png += png_bytes
            total_webp += webp_bytes
            pct = (1.0 - (webp_bytes / max(1, png_bytes))) * 100.0
            print(f"  {webp_path.relative_to(ROOT)}: {png_bytes/1024:.0f} KB -> {webp_bytes/1024:.0f} KB ({pct:.1f}% smaller)")
    return count, total_png, total_webp


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate PRISM PWA icons, OG card, and optional WebP map copies.")
    parser.add_argument("--webp-maps", action="store_true", help="Also emit sibling .webp map files.")
    parser.add_argument("--quality", type=int, default=82, help="WebP quality (default: 82).")
    args = parser.parse_args()

    print("Generating PWA icons...")
    for path, size, nbytes in generate_icons():
        print(f"  {path.relative_to(ROOT)}: {size[0]}x{size[1]} ({nbytes/1024:.1f} KB)")

    og_path, og_size, og_bytes = generate_og_image()
    print(f"  {og_path.relative_to(ROOT)}: {og_size[0]}x{og_size[1]} ({og_bytes/1024:.1f} KB)")

    if args.webp_maps:
        print("Generating sibling WebP maps...")
        count, png_b, webp_b = generate_webp_maps(quality=args.quality)
        pct = (1.0 - (webp_b / max(1, png_b))) * 100.0
        print(f"WebP summary: {count} maps, {png_b/1048576:.1f} MB -> {webp_b/1048576:.1f} MB ({pct:.1f}% reduction)")


if __name__ == "__main__":
    main()
