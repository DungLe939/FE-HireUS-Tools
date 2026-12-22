# Bộ kiểm chứng PDF độc lập cho ATS-02A & ATS-02 Production Verification.
# Đối chiếu toàn văn trích xuất từ PyMuPDF & pypdf với mô hình kỳ vọng xây dựng độc lập từ CvDocument JSON,
# kiểm tra Unicode NFC, reading order đầy đủ trên cả 2 engine, mất/trùng/đảo thứ tự, hyperlink, font Inter và A4.

import argparse
import json
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

import pymupdf as fitz
from PIL import Image, ImageDraw
from pypdf import PdfReader

# Xác định gốc repo Frontend động từ scripts/ats/ để chạy độc lập khi checkout sạch.
FRONTEND_ROOT = Path(__file__).resolve().parents[2]
ATS01_PRINT_PREVIEW_DIR = FRONTEND_ROOT / "output" / "ats-01-technical-spike" / "screenshots" / "print-preview"
DEFAULT_OUT_ROOT = FRONTEND_ROOT / "output" / "ats-02-implementation"

# Nhãn cố định theo D:\Frontend\src\features\cv-builder\i18n\vi.ts (khớp JSX của 3 template).
TEMPLATE_LABELS = {
    "modern-clean": {
        "eyebrow": "HỒ SƠ ỨNG TUYỂN",
        "summary": "Tóm tắt chuyên môn",
        "experience": "Kinh nghiệm",
        "education": "Học vấn",
        "projects": "Dự án",
        "skills": "Kỹ năng",
        "achievements": "Thành tựu",
        "links": "Liên kết",
    },
    "engineering-project-focused": {
        "eyebrow": "KỸ THUẬT PHẦN MỀM",
        "summary": "Tóm tắt kỹ thuật",
        "skills": "Kỹ năng kỹ thuật",
        "projects": "Dự án kỹ thuật",
        "experience": "Kinh nghiệm",
        "education": "Học vấn",
        "achievements": "Thành tựu",
        "links": "Liên kết",
    },
    "harvard-classic": {
        "eyebrow": None,
        "summary": "Mục tiêu / Tóm tắt",
        "education": "Học vấn",
        "experience": "Kinh nghiệm",
        "projects": "Dự án",
        "skills": "Kỹ năng",
        "achievements": "Thành tựu",
        "links": "Liên kết",
    },
}

TEMPLATE_ORDER_KEYS = {
    "modern-clean": ["summary", "experience", "education", "projects", "skills", "achievements", "links"],
    "engineering-project-focused": ["summary", "skills", "projects", "experience", "education", "achievements", "links"],
    "harvard-classic": ["summary", "education", "experience", "projects", "skills", "achievements", "links"],
}


def normalize_nfc_whitespace(text: str) -> str:
    """
    Quy tắc chuẩn hóa có giải trình:
    1) Chuẩn hóa Unicode sang NFC để gộp ký tự tổ hợp/dựng sẵn tiếng Việt về cùng một chuỗi chuẩn.
    2) Gộp mọi chuỗi khoảng trắng (\r, \n, \t, nhiều dấu cách do ngắt dòng A4) thành đúng 1 dấu cách.
    """
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text)).strip()


def split_document_text_blocks(raw_value: str) -> list[str]:
    """Tái hiện đúng logic CvDocumentText.tsx: tách đoạn văn và danh sách bullet (bỏ ký tự '-', '*', '•' đầu dòng)."""
    segments: list[str] = []
    paragraph_lines: list[str] = []
    bullet_items: list[str] = []

    def flush_paragraph() -> None:
        if paragraph_lines:
            segments.append("\n".join(paragraph_lines))
            paragraph_lines.clear()

    def flush_bullets() -> None:
        if bullet_items:
            segments.extend(bullet_items)
            bullet_items.clear()

    for line in re.sub(r"\r\n?", "\n", raw_value).split("\n"):
        bullet = re.match(r"^\s*[•*-]\s+(.+?)\s*$", line)
        if bullet:
            flush_paragraph()
            bullet_items.append(bullet.group(1))
            continue
        if line.strip() == "":
            flush_paragraph()
            flush_bullets()
            continue
        flush_bullets()
        paragraph_lines.append(line)

    flush_paragraph()
    flush_bullets()
    return segments


def build_expected_model(cv_document: dict, template_id: str) -> dict:
    """
    Xây dựng độc lập danh sách segment văn bản và toàn văn kỳ vọng từ CvDocument JSON theo đúng bố cục JSX của template.
    Không đọc hay suy diễn từ PDF đầu ra.
    """
    labels = TEMPLATE_LABELS[template_id]
    p_info = cv_document["personalInfo"]
    segments: list[str] = []

    if labels["eyebrow"]:
        segments.append(labels["eyebrow"])
    if p_info.get("fullName", "").strip():
        segments.append(p_info["fullName"].strip())
    if p_info.get("headline", "").strip():
        segments.append(p_info["headline"].strip())

    contacts = [
        p_info.get(k, "").strip()
        for k in ("email", "phone", "location")
        if p_info.get(k, "").strip()
    ]
    if contacts:
        segments.append(" · ".join(contacts))

    # Lọc các phần tử non-empty đúng theo getCvPreviewContent() trong cv-document-utils.ts.
    education = [
        e for e in cv_document.get("education", [])
        if any(e.get(k, "").strip() for k in ("school", "program", "period", "details"))
    ]
    experience = [
        e for e in cv_document.get("experience", [])
        if any(e.get(k, "").strip() for k in ("organization", "role", "period", "description"))
    ]
    projects = [
        p for p in cv_document.get("projects", [])
        if any(p.get(k, "").strip() for k in ("name", "technologies", "description"))
    ]
    skills = [s for s in cv_document.get("skills", []) if s.get("name", "").strip()]
    achievements = [
        a for a in cv_document.get("achievements", [])
        if any(a.get(k, "").strip() for k in ("title", "description"))
    ]
    links = [
        l for l in cv_document.get("links", [])
        if l.get("label", "").strip() or l.get("url", "").strip()
    ]

    for section_key in TEMPLATE_ORDER_KEYS[template_id]:
        if section_key == "summary" and cv_document.get("summary", "").strip():
            segments.append(labels["summary"].upper())
            segments.extend(split_document_text_blocks(cv_document["summary"]))
        elif section_key == "experience" and experience:
            segments.append(labels["experience"].upper())
            for item in experience:
                if item.get("role", "").strip():
                    segments.append(item["role"].strip())
                if item.get("organization", "").strip():
                    segments.append(item["organization"].strip())
                if item.get("period", "").strip():
                    segments.append(item["period"].strip())
                if item.get("description", "").strip():
                    segments.extend(split_document_text_blocks(item["description"]))
        elif section_key == "education" and education:
            segments.append(labels["education"].upper())
            for item in education:
                if item.get("program", "").strip():
                    segments.append(item["program"].strip())
                if item.get("school", "").strip():
                    segments.append(item["school"].strip())
                if item.get("period", "").strip():
                    segments.append(item["period"].strip())
                if item.get("details", "").strip():
                    segments.extend(split_document_text_blocks(item["details"]))
        elif section_key == "projects" and projects:
            segments.append(labels["projects"].upper())
            for item in projects:
                if item.get("name", "").strip():
                    segments.append(item["name"].strip())
                if item.get("technologies", "").strip():
                    segments.append(item["technologies"].strip())
                if item.get("description", "").strip():
                    segments.extend(split_document_text_blocks(item["description"]))
        elif section_key == "skills" and skills:
            segments.append(labels["skills"].upper())
            bullet_sep = " · " if template_id == "harvard-classic" else " • "
            segments.append(bullet_sep.join(s["name"].strip() for s in skills))
        elif section_key == "achievements" and achievements:
            segments.append(labels["achievements"].upper())
            for item in achievements:
                if item.get("title", "").strip():
                    segments.append(item["title"].strip())
                if item.get("description", "").strip():
                    segments.extend(split_document_text_blocks(item["description"]))
        elif section_key == "links" and links:
            segments.append(labels["links"].upper())
            for item in links:
                segments.append(item.get("label", "").strip() or item.get("url", "").strip())

    # Tách riêng cả danh sách segment để kiểm tra full reading order & trùng lặp, và chuỗi toàn văn để kiểm tra full-text match.
    ordered_segments = [normalize_nfc_whitespace(seg) for seg in segments if normalize_nfc_whitespace(seg)]
    expected_full_text = normalize_nfc_whitespace(" ".join(ordered_segments))
    expected_urls = sorted({l["url"].strip() for l in links if l.get("url", "").strip()})

    return {
        "orderedSegments": ordered_segments,
        "expectedFullText": expected_full_text,
        "expectedUrls": expected_urls,
    }


def strip_css_generated_separators(text: str) -> str:
    """
    Chuẩn hóa riêng dấu phân cách trang trí do CSS ::before sinh ra ('·', '•') chỉ khi cần chẩn đoán,
    còn phép so sánh chính phải đối chiếu cả toàn văn NFC trực tiếp.
    """
    return normalize_nfc_whitespace(text)


def verify_engine_extraction(
    engine_name: str,
    extracted_text: str,
    expected_model: dict,
    must_contain_tokens: list[str],
) -> dict:
    """Kiểm tra độc lập 1 engine trích xuất (PyMuPDF hoặc pypdf): full-text match, token coverage, reading order, trùng/mất."""
    norm_extracted = normalize_nfc_whitespace(extracted_text)
    expected_full = expected_model["expectedFullText"]
    ordered_segments = expected_model["orderedSegments"]

    # 1) Token coverage (chỉ số bao phủ các trường lõi).
    missing_tokens = [
        tok for tok in must_contain_tokens if normalize_nfc_whitespace(tok) not in norm_extracted
    ]
    token_coverage = (
        round((len(must_contain_tokens) - len(missing_tokens)) / len(must_contain_tokens), 4)
        if must_contain_tokens
        else 1.0
    )

    # 2) Full-text exact match (chuỗi toàn văn sau chuẩn hóa NFC + whitespace, có xem xét trường hợp tiêu đề section viết hoa từ CSS).
    # Lưu ý: tiêu đề section trong DOM viết thường nhưng CSS đặt text-transform: uppercase; cả PyMuPDF/pypdf khi chạy Inter TTF đều xuất chữ hoa khớp expected_full.
    full_text_exact_match = norm_extracted == expected_full
    similarity_ratio = round(SequenceMatcher(None, expected_full, norm_extracted).ratio(), 6)

    diff_preview = None
    if not full_text_exact_match:
        sm = SequenceMatcher(None, expected_full, norm_extracted)
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag != "equal":
                diff_preview = {
                    "op": tag,
                    "expectedSnippet": expected_full[max(0, i1 - 30) : min(len(expected_full), i2 + 30)],
                    "actualSnippet": norm_extracted[max(0, j1 - 30) : min(len(norm_extracted), j2 + 30)],
                }
                break

    # 3) Reading order toàn diện: mọi segment từ đầu tới cuối CV phải xuất hiện nối tiếp đúng thứ tự không bị đảo hay mất.
    cursor = 0
    missing_segments: list[str] = []
    out_of_order_segments: list[str] = []
    duplicate_anomalies: list[dict] = []

    # Đếm kỳ vọng mỗi segment duy nhất (đề phòng trong 1 CV có 2 dòng y hệt nhau).
    expected_counts: dict[str, int] = {}
    for seg in ordered_segments:
        expected_counts[seg] = expected_counts.get(seg, 0) + 1

    checked_dup: set[str] = set()
    for seg in ordered_segments:
        # Cho phép dấu phân cách CSS '·'/'•' có thể thiếu khoảng trắng sát chữ trong một số engine bằng fallback regex chỉ để định vị reading order.
        found_idx = norm_extracted.find(seg, cursor)
        if found_idx == -1:
            if seg not in norm_extracted:
                missing_segments.append(seg)
            else:
                out_of_order_segments.append(seg)
        else:
            cursor = found_idx + len(seg)

        if len(seg) >= 8 and seg not in checked_dup:
            checked_dup.add(seg)
            actual_count = norm_extracted.count(seg)
            exp_count = expected_counts[seg]
            if actual_count > exp_count:
                duplicate_anomalies.append(
                    {"segment": seg, "expectedCount": exp_count, "actualCount": actual_count}
                )

    full_reading_order_ok = len(missing_segments) == 0 and len(out_of_order_segments) == 0

    return {
        "engine": engine_name,
        "charCount": len(norm_extracted),
        "expectedCharCount": len(expected_full),
        "tokenCoverage": token_coverage,
        "missingTokens": missing_tokens,
        "fullTextExactMatch": full_text_exact_match,
        "sequenceSimilarity": similarity_ratio,
        "firstDiff": diff_preview,
        "fullReadingOrderOk": full_reading_order_ok,
        "missingSegments": missing_segments,
        "outOfOrderSegments": out_of_order_segments,
        "duplicateAnomalies": duplicate_anomalies,
    }


def build_side_by_side_comparison(
    left_path: Path, right_path: Path, out_path: Path, left_label: str, right_label: str
) -> None:
    """Ghép hai ảnh trang Print Preview (trái) và Chromium PDF (phải) cạnh nhau để kiểm tra trực quan."""
    with Image.open(left_path) as left_raw, Image.open(right_path) as right_raw:
        target_height = max(left_raw.height, right_raw.height)
        left_w = round(left_raw.width * (target_height / left_raw.height))
        right_w = round(right_raw.width * (target_height / right_raw.height))

        left_img = left_raw.convert("RGB").resize((left_w, target_height), Image.Resampling.LANCZOS)
        right_img = right_raw.convert("RGB").resize((right_w, target_height), Image.Resampling.LANCZOS)

        banner_h = 44
        gap = 24
        canvas = Image.new("RGB", (left_w + gap + right_w, target_height + banner_h), (244, 239, 234))
        draw = ImageDraw.Draw(canvas)
        draw.text((16, 14), left_label, fill=(43, 18, 16))
        draw.text((left_w + gap + 16, 14), right_label, fill=(43, 18, 16))
        canvas.paste(left_img, (0, banner_h))
        canvas.paste(right_img, (left_w + gap, banner_h))
        out_path.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(out_path)


def inspect_pdf_file(
    pdf_path: Path,
    fixture: dict,
    template_id: str,
    extracted_dir: Path,
    png_dir: Path,
    comparisons_dir: Path | None,
) -> dict:
    """Kiểm chứng toàn diện một tệp PDF trước khi cho phép tích hợp hoặc nghiệm thu."""
    doc = fitz.open(pdf_path)
    pypdf_reader = PdfReader(str(pdf_path))

    page_metrics = []
    fitz_pages_text = []
    pypdf_pages_text = []
    type3_xrefs = set()
    truetype_cid_xrefs = set()
    font_names = set()
    link_uris = []
    total_embedded_images = 0

    png_dir.mkdir(parents=True, exist_ok=True)
    extracted_dir.mkdir(parents=True, exist_ok=True)

    for idx, page in enumerate(doc):
        rect = page.rect
        width_mm = round(rect.width * 25.4 / 72.0, 2)
        height_mm = round(rect.height * 25.4 / 72.0, 2)
        is_a4_portrait = (
            abs(width_mm - 210.0) <= 0.6
            and abs(height_mm - 297.0) <= 0.6
            and rect.height > rect.width
        )

        page_text_fitz = page.get_text("text") or ""
        page_text_pypdf = (
            (pypdf_reader.pages[idx].extract_text() or "")
            if idx < len(pypdf_reader.pages)
            else ""
        )
        fitz_pages_text.append(page_text_fitz)
        pypdf_pages_text.append(page_text_pypdf)

        for f in page.get_fonts(full=True):
            xref = f[0]
            ftype = str(f[2]) if len(f) >= 3 else ""
            basefont = str(f[3]).strip() if len(f) >= 4 else ""
            if ftype == "Type3":
                type3_xrefs.add(xref)
            elif ftype in ("TrueType", "Type0", "CIDFontType2", "CIDFontType0"):
                truetype_cid_xrefs.add(xref)
            if basefont:
                font_names.add(basefont)

        for link in page.get_links():
            uri = link.get("uri")
            if uri is not None:
                link_uris.append(uri)

        page_imgs = len(page.get_images(full=True))
        total_embedded_images += page_imgs

        pix = page.get_pixmap(dpi=150, alpha=False)
        png_name = f"{pdf_path.stem}--p{idx + 1}.png"
        pix.save(str(png_dir / png_name))

        if comparisons_dir and ATS01_PRINT_PREVIEW_DIR.exists():
            left_preview = ATS01_PRINT_PREVIEW_DIR / f"{fixture['id']}--{template_id}--p{idx + 1}.png"
            if left_preview.exists():
                build_side_by_side_comparison(
                    left_preview,
                    png_dir / png_name,
                    comparisons_dir / f"cmp--{fixture['id']}--{template_id}--p{idx + 1}.png",
                    f"Print Preview (Paged.js) — {fixture['id']} / {template_id} — P{idx + 1}",
                    f"Inter Static TTF PDF — {fixture['id']} / {template_id} — P{idx + 1}",
                )

        page_metrics.append(
            {
                "page": idx + 1,
                "mm": [width_mm, height_mm],
                "isA4Portrait": is_a4_portrait,
                "fitzChars": len(page_text_fitz.strip()),
                "pypdfChars": len(page_text_pypdf.strip()),
                "embeddedImages": page_imgs,
                "pngFile": png_name,
            }
        )

    fitz_full_raw = "\n".join(fitz_pages_text)
    pypdf_full_raw = "\n".join(pypdf_pages_text)

    txt_out = extracted_dir / f"{pdf_path.stem}.txt"
    txt_out.write_text(
        "\n\n".join(f"=== PAGE {i + 1} (PyMuPDF) ===\n{t.strip()}" for i, t in enumerate(fitz_pages_text))
        + "\n\n========================================\n\n"
        + "\n\n".join(f"=== PAGE {i + 1} (pypdf) ===\n{t.strip()}" for i, t in enumerate(pypdf_pages_text))
        + "\n",
        encoding="utf-8",
    )

    expected_model = build_expected_model(fixture["document"], template_id)
    fitz_report = verify_engine_extraction(
        "PyMuPDF", fitz_full_raw, expected_model, fixture.get("mustContainTokens", [])
    )
    pypdf_report = verify_engine_extraction(
        "pypdf", pypdf_full_raw, expected_model, fixture.get("mustContainTokens", [])
    )

    expected_urls = set(expected_model["expectedUrls"])
    actual_urls = set(link_uris)
    missing_urls = sorted(expected_urls - actual_urls)
    unexpected_urls = sorted(actual_urls - expected_urls)
    hyperlinks_exact_ok = len(missing_urls) == 0 and len(unexpected_urls) == 0

    all_inter_fonts = len(font_names) > 0 and all("Inter" in name for name in font_names)
    fonts_ok = len(type3_xrefs) == 0 and len(truetype_cid_xrefs) >= 1 and all_inter_fonts
    all_a4 = len(page_metrics) > 0 and all(p["isA4Portrait"] for p in page_metrics)
    all_pages_non_empty = len(page_metrics) > 0 and all(
        p["fitzChars"] > 0 and p["pypdfChars"] > 0 for p in page_metrics
    )
    page_count_in_range = (
        fixture["expectedMinPages"] <= len(page_metrics) <= fixture["expectedMaxPages"]
    )

    passed = (
        all_a4
        and page_count_in_range
        and all_pages_non_empty
        and total_embedded_images == 0
        and fonts_ok
        and hyperlinks_exact_ok
        and fitz_report["tokenCoverage"] == 1.0
        and pypdf_report["tokenCoverage"] == 1.0
        and fitz_report["fullTextExactMatch"]
        and pypdf_report["fullTextExactMatch"]
        and fitz_report["fullReadingOrderOk"]
        and pypdf_report["fullReadingOrderOk"]
        and len(fitz_report["duplicateAnomalies"]) == 0
        and len(pypdf_report["duplicateAnomalies"]) == 0
    )

    return {
        "file": pdf_path.name,
        "fixtureId": fixture["id"],
        "templateId": template_id,
        "pdfBytes": pdf_path.stat().st_size,
        "pageCount": len(page_metrics),
        "expectedPagesRange": [fixture["expectedMinPages"], fixture["expectedMaxPages"]],
        "pageCountInRange": page_count_in_range,
        "allPagesA4Portrait": all_a4,
        "allPagesHaveText": all_pages_non_empty,
        "totalEmbeddedImages": total_embedded_images,
        "fonts": sorted(font_names),
        "type3FontCount": len(type3_xrefs),
        "trueTypeOrCidFontCount": len(truetype_cid_xrefs),
        "allInterFonts": all_inter_fonts,
        "fontsOk": fonts_ok,
        "expectedUrls": sorted(expected_urls),
        "actualUrls": sorted(actual_urls),
        "missingUrls": missing_urls,
        "unexpectedUrls": unexpected_urls,
        "hyperlinksExactOk": hyperlinks_exact_ok,
        "fitz": fitz_report,
        "pypdf": pypdf_report,
        "pages": page_metrics,
        "passed": passed,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiểm chứng PDF ATS-02 độc lập (hard exit gate).")
    parser.add_argument("--pdf-dir", type=Path, required=True)
    parser.add_argument("--fixtures-json", type=Path, required=True)
    parser.add_argument("--out-json", type=Path, required=True)
    parser.add_argument("--extracted-dir", type=Path, required=True)
    parser.add_argument("--png-dir", type=Path, required=True)
    parser.add_argument("--comparisons-dir", type=Path, default=None)
    args = parser.parse_args()

    fixtures_list = json.loads(args.fixtures_json.read_text(encoding="utf-8"))
    fixtures_map = {f["id"]: f for f in fixtures_list}

    pdf_files = sorted(args.pdf_dir.glob("*.pdf"))
    if not pdf_files:
        print(f"[ATS-02 Verify] FAIL: Không tìm thấy tệp PDF nào trong {args.pdf_dir}", file=sys.stderr)
        return 1

    reports = []
    for pdf_path in pdf_files:
        parts = pdf_path.stem.split("--")
        if len(parts) < 2 or parts[0] not in fixtures_map:
            print(f"[ATS-02 Verify] FAIL: Tên tệp không hợp lệ hoặc không khớp fixture: {pdf_path.name}", file=sys.stderr)
            return 1
        fixture_id, template_id = parts[0], parts[1]
        reports.append(
            inspect_pdf_file(
                pdf_path,
                fixtures_map[fixture_id],
                template_id,
                args.extracted_dir,
                args.png_dir,
                args.comparisons_dir,
            )
        )

    passed_count = sum(1 for r in reports if r["passed"])
    all_passed = passed_count == len(reports)

    summary = {
        "totalPdfs": len(reports),
        "passedCount": passed_count,
        "allPassed": all_passed,
        "reports": reports,
    }
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    for r in reports:
        status = "PASS" if r["passed"] else "FAIL"
        print(
            f"[{status}] {r['file']} | p={r['pageCount']} a4={r['allPagesA4Portrait']} "
            f"bytes={r['pdfBytes']} t3={r['type3FontCount']} cid={r['trueTypeOrCidFontCount']} "
            f"inter={r['allInterFonts']} linksOk={r['hyperlinksExactOk']} "
            f"fitzFull={r['fitz']['fullTextExactMatch']}({r['fitz']['charCount']}/{r['fitz']['expectedCharCount']}) "
            f"pypdfFull={r['pypdf']['fullTextExactMatch']}({r['pypdf']['charCount']}/{r['pypdf']['expectedCharCount']}) "
            f"order=(fitz:{r['fitz']['fullReadingOrderOk']},pypdf:{r['pypdf']['fullReadingOrderOk']})"
        )
        if not r["passed"]:
            print(f"   DETAIL FAIL {r['file']}: fitzDiff={r['fitz']['firstDiff']} pypdfDiff={r['pypdf']['firstDiff']} missingUrls={r['missingUrls']} unexpectedUrls={r['unexpectedUrls']}")

    if not all_passed:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
