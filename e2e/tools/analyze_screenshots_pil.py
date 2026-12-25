import json
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "visual-audit-output"
MANIFEST_PATH = OUTPUT_DIR / "audit-manifest.json"
ANNOTATED_DIR = OUTPUT_DIR / "annotated"
SHEETS_DIR = OUTPUT_DIR / "sheets"
REPORT_PATH = OUTPUT_DIR / "pillow-audit-report.json"

# Background RGB tolerance for detecting active pixels touching clipped right/bottom edges
WHITE_BG = (255, 255, 255)
SLATE50_BG = (248, 250, 252)


def is_bg_pixel(rgb, tol=14):
    r, g, b = rgb[:3]
    for bg in (WHITE_BG, SLATE50_BG):
        if abs(r - bg[0]) <= tol and abs(g - bg[1]) <= tol and abs(b - bg[2]) <= tol:
            return True
    return False


def analyze_image_pixels(img_path: Path):
    """Run Pillow pixel-level checks: edge clipping, blank screen, contrast variance."""
    with Image.open(img_path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        stat = ImageStat.Stat(rgb)
        mean_luma = sum(stat.mean) / 3.0
        stddev_avg = sum(stat.stddev) / 3.0

        # Check right-edge non-background pixel density (exclude scrollbar area if desktop)
        get_pixels = getattr(rgb, "get_flattened_data", rgb.getdata)
        right_strip = rgb.crop((max(0, w - 3), 56, w, h))
        right_pixels = list(getattr(right_strip, "get_flattened_data", right_strip.getdata)())
        right_non_bg = sum(1 for p in right_pixels if not is_bg_pixel(p))
        right_edge_ratio = right_non_bg / max(1, len(right_pixels))

        # Check bottom-edge non-background pixel density
        bottom_strip = rgb.crop((0, max(0, h - 3), w, h))
        bottom_pixels = list(getattr(bottom_strip, "get_flattened_data", bottom_strip.getdata)())
        bottom_non_bg = sum(1 for p in bottom_pixels if not is_bg_pixel(p))
        bottom_edge_ratio = bottom_non_bg / max(1, len(bottom_pixels))

        return {
            "width": w,
            "height": h,
            "mean_luma": round(mean_luma, 2),
            "stddev_avg": round(stddev_avg, 2),
            "is_blank_or_solid": stddev_avg < 3.0,
            "right_edge_touch_ratio": round(right_edge_ratio, 3),
            "bottom_edge_touch_ratio": round(bottom_edge_ratio, 3),
        }


def annotate_screenshot(src_path: Path, dst_path: Path, findings_for_shot):
    """Draw red/amber bounding boxes around DOM-clipped or overflowing elements."""
    with Image.open(src_path) as im:
        rgb = im.convert("RGB")
        draw = ImageDraw.Draw(rgb)
        w, h = rgb.size

        for item in findings_for_shot:
            box = item.get("rect")
            severity = item.get("severity", "HIGH")
            color = (220, 38, 38) if severity in ("CRITICAL", "HIGH") else (217, 119, 6)
            if box:
                x1 = max(0, min(w - 2, int(box["x"])))
                y1 = max(0, min(h - 2, int(box["y"])))
                x2 = max(x1 + 2, min(w - 1, int(box["x"] + box["width"])))
                y2 = max(y1 + 2, min(h - 1, int(box["y"] + box["height"])))
                draw.rectangle([x1, y1, x2, y2], outline=color, width=3)
                label = (item.get("rule") or "ISSUE")[:32]
                ty = max(0, y1 - 16)
                draw.rectangle([x1, ty, min(w - 1, x1 + len(label) * 7 + 8), ty + 16], fill=color)
                draw.text((x1 + 4, ty + 2), label, fill=(255, 255, 255))

        dst_path.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(dst_path)


def build_contact_sheet(entries, out_path: Path, title: str, cols: int = 3, thumb_w: int = 460):
    """Stitch multiple screenshots into a single Pillow contact sheet for fast Agent AI visual audit."""
    if not entries:
        return None
    thumbs = []
    font = ImageFont.load_default()

    for entry in entries:
        img_path = Path(entry["display_path"])
        if not img_path.exists():
            continue
        with Image.open(img_path) as im:
            im_rgb = im.convert("RGB")
            ratio = thumb_w / im_rgb.width
            thumb_h = max(120, int(im_rgb.height * ratio))
            resized = im_rgb.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)

            card = Image.new("RGB", (thumb_w + 16, thumb_h + 44), (241, 245, 249))
            card.paste(resized, (8, 36))
            d = ImageDraw.Draw(card)
            border_col = (220, 38, 38) if entry["issue_count"] > 0 else (34, 197, 94)
            d.rectangle([0, 0, card.width - 1, card.height - 1], outline=border_col, width=3)
            caption = f"{entry['label']} | issues={entry['issue_count']}"
            d.text((10, 12), caption[:64], fill=(15, 23, 42), font=font)
            thumbs.append(card)

    if not thumbs:
        return None

    rows = (len(thumbs) + cols - 1) // cols
    cell_w = max(t.width for t in thumbs)
    cell_h = max(t.height for t in thumbs)
    header_h = 44
    sheet = Image.new("RGB", (cols * cell_w + (cols + 1) * 16, header_h + rows * (cell_h + 16) + 16), (255, 255, 255))
    sd = ImageDraw.Draw(sheet)
    sd.rectangle([0, 0, sheet.width, header_h], fill=(30, 41, 59))
    sd.text((16, 14), title, fill=(255, 255, 255), font=font)

    for idx, card in enumerate(thumbs):
        r = idx // cols
        c = idx % cols
        x = 16 + c * (cell_w + 16)
        y = header_h + 16 + r * (cell_h + 16)
        sheet.paste(card, (x, y))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    return str(out_path)


def main():
    if not MANIFEST_PATH.exists():
        print(f"Manifest not found: {MANIFEST_PATH}", file=sys.stderr)
        sys.exit(1)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    screenshots = manifest.get("screenshots", [])
    ANNOTATED_DIR.mkdir(parents=True, exist_ok=True)
    SHEETS_DIR.mkdir(parents=True, exist_ok=True)

    enriched = []
    sheet_groups = {}

    for shot in screenshots:
        src = Path(shot["file"])
        if not src.exists():
            continue
        px_stats = analyze_image_pixels(src)
        findings = list(shot.get("findings", []))

        if px_stats["is_blank_or_solid"]:
            findings.append({
                "severity": "CRITICAL",
                "rule": "RENDER_BLANK_SCREEN",
                "detail": f"Layar tampak kosong/solid (stddev={px_stats['stddev_avg']}).",
            })

        display_path = src
        if findings:
            annotated_path = ANNOTATED_DIR / src.name
            annotate_screenshot(src, annotated_path, findings)
            display_path = annotated_path

        entry = {
            **shot,
            "pixel_metrics": px_stats,
            "findings": findings,
            "issue_count": len(findings),
            "display_path": str(display_path),
        }
        enriched.append(entry)

        group_key = shot.get("group", "other")
        sheet_groups.setdefault(group_key, []).append(entry)

    generated_sheets = {}
    for group_key, items in sheet_groups.items():
        cols = 4 if group_key == "mobile" else (3 if group_key in ("tablet", "popups") else 2)
        thumb_w = 340 if cols >= 3 else 560
        out_sheet = SHEETS_DIR / f"sheet_{group_key}.png"
        saved = build_contact_sheet(
            items,
            out_sheet,
            f"PILLOW VISUAL QA AUDIT - {group_key.upper()} ({len(items)} screens)",
            cols=cols,
            thumb_w=thumb_w,
        )
        if saved:
            generated_sheets[group_key] = saved

    report = {
        "total_screenshots": len(enriched),
        "total_with_issues": sum(1 for e in enriched if e["issue_count"] > 0),
        "popup_audit": manifest.get("popup_audit", []),
        "sheets": generated_sheets,
        "screenshots": enriched,
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Pillow audit complete: {report['total_screenshots']} screenshots, {report['total_with_issues']} flagged, {len(manifest.get('popup_audit', []))} popups checked.")


if __name__ == "__main__":
    main()
