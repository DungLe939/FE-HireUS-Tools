# Bộ kiểm chứng PDF tái lập cho ATS-04: ghim phiên bản thư viện trong JSON, bắt buộc đủ ma trận 3x3,
# giữ strict fullTextExactMatch trên cả PyMuPDF & pypdf, kiểm PUA=0 và hỗ trợ full-text cho từng UI PDF riêng lẻ.

import argparse
import json
import platform
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

import PIL
import pypdf as pypdf_pkg
import pymupdf as fitz
from PIL import Image, ImageDraw
from pypdf import PdfReader

# Xác định gốc repo Frontend động từ scripts/ats/ để chạy độc lập khi checkout sạch.
FRONTEND_ROOT = Path(__file__).resolve().parents[2]
ATS01_PRINT_PREVIEW_DIR = FRONTEND_ROOT / "output" / "ats-01-technical-spike" / "screenshots" / "print-preview"
EXPECTED_TEMPLATE_IDS = ("modern-clean", "engineering-project-focused", "harvard-classic")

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


def collect_python_environment() -> dict:
    """Thu thập phiên bản Python và các thư viện PDF thực tế để ghi vào JSON kiểm chứng."""
    return {
        "pythonVersion": platform.python_version(),
        "dependencies": {
            "pymupdf": getattr(fitz, "__version__", "unknown"),
            "pypdf": getattr(pypdf_pkg, "__version__", "unknown"),
            "pillow": getattr(PIL, "__version__", "unknown"),
        },
    }


def normalize_nfc_whitespace(text: str) -> str:
    """
    Chuẩn hóa chặt theo Unicode NFC và gộp chuỗi khoảng trắng liên tiếp do ngắt dòng A4 thành 1 dấu cách.
    Không bao giờ bỏ khoảng trắng giữa các từ.
    """
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text)).strip()


def normalize_separator_compat(text: str) -> str:
    """
    Quy tắc tương thích có phạm vi hẹp cho khoảng trắng quanh dấu phân cách CSS ::before ('·' U+00B7 và '•' U+2022)
    giữa các phiên bản pypdf khác nhau (ví dụ pypdf 5.9.0 vs 6.21.1): chỉ chuẩn hóa đúng 1 dấu cách hai bên '·'/'•',
    tuyệt đối không chạm khoảng trắng giữa các từ thông thường để không che lỗi dính từ.
    """
    norm = normalize_nfc_whitespace(text)
    norm = re.sub(r"\s*([·•])\s*", r" \1 ", norm)
    return re.sub(r"\s+", " ", norm).strip()


def count_pua_chars(text: str) -> int:
    """Đếm số ký tự Private Use Area (U+E000..U+F8FF) phát sinh khi PDF mã hóa sai glyph."""
    return len(re.findall(r"[\ue000-\uf8ff]", text))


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
    """Xây dựng độc lập danh sách segment, toàn văn kỳ vọng và tập URL từ CvDocument JSON và template."""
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

    ordered_segments = [normalize_nfc_whitespace(seg) for seg in segments if normalize_nfc_whitespace(seg)]
    expected_full_text = normalize_nfc_whitespace(" ".join(ordered_segments))
    expected_urls = sorted({l["url"].strip() for l in links if l.get("url", "").strip()})

    return {
        "orderedSegments": ordered_segments,
        "expectedFullText": expected_full_text,
        "expectedUrls": expected_urls,
    }


def derive_default_tokens(cv_document: dict) -> list[str]:
    """Tạo danh sách token cốt lõi mặc định khi kiểm chứng từng tệp UI PDF riêng lẻ."""
    tokens: list[str] = []
    if cv_document.get("personalInfo", {}).get("fullName", "").strip():
        tokens.append(cv_document["personalInfo"]["fullName"].strip())
    if cv_document.get("summary", "").strip():
        tokens.append(cv_document["summary"].strip()[:60])
    return tokens


def verify_engine_extraction(
    engine_name: str,
    extracted_text: str,
    expected_model: dict,
    must_contain_tokens: list[str],
) -> dict:
    """Kiểm tra độc lập 1 engine: strict full-text, separator compat, token coverage, reading order, trùng/mất và PUA."""
    norm_extracted = normalize_nfc_whitespace(extracted_text)
    expected_full = expected_model["expectedFullText"]
    ordered_segments = expected_model["orderedSegments"]
    pua_count = count_pua_chars(extracted_text)

    # 1) Token coverage.
    missing_tokens = [
        tok for tok in must_contain_tokens if normalize_nfc_whitespace(tok) not in norm_extracted
    ]
    token_coverage = (
        round((len(must_contain_tokens) - len(missing_tokens)) / len(must_contain_tokens), 4)
        if must_contain_tokens
        else 1.0
    )

    # 2) Strict full-text exact match (giữ nguyên chuẩn nghiêm ngặt).
    full_text_exact_match = norm_extracted == expected_full
    # 2b) Metric tương thích khoảng trắng quanh dấu phân cách '·'/'•' (chẩn đoán cho pypdf phiên bản cũ hơn).
    compat_extracted = normalize_separator_compat(extracted_text)
    compat_expected = normalize_separator_compat(expected_full)
    separator_whitespace_compat_match = compat_extracted == compat_expected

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

    # 3) Reading order và trùng lặp toàn bộ segment.
    cursor = 0
    missing_segments: list[str] = []
    out_of_order_segments: list[str] = []
    duplicate_anomalies: list[dict] = []

    expected_counts: dict[str, int] = {}
    for seg in ordered_segments:
        expected_counts[seg] = expected_counts.get(seg, 0) + 1

    checked_dup: set[str] = set()
    for seg in ordered_segments:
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
        "puaCharCount": pua_count,
        "tokenCoverage": token_coverage,
        "missingTokens": missing_tokens,
        "fullTextExactMatch": full_text_exact_match,
        "separatorWhitespaceCompatMatch": separator_whitespace_compat_match,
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
    """Ghép hai ảnh trang Print Preview (trái) và PDF (phải) để đối chiếu trực quan."""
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
    extracted_dir: Path | None = None,
    png_dir: Path | None = None,
    comparisons_dir: Path | None = None,
) -> dict:
    """Kiểm chứng toàn diện 1 tệp PDF trước khi kết luận đạt."""
    with fitz.open(pdf_path) as doc:
        pypdf_reader = PdfReader(str(pdf_path))

        page_metrics = []
        fitz_pages_text = []
        pypdf_pages_text = []
        type3_xrefs = set()
        truetype_cid_xrefs = set()
        font_names = set()
        actual_urls = set()
        total_embedded_images = 0

        for idx, page in enumerate(doc):
            page_num = idx + 1
            rect = page.rect
            w_mm = round(rect.width * 25.4 / 72.0, 2)
            h_mm = round(rect.height * 25.4 / 72.0, 2)
            is_a4_portrait = abs(w_mm - 210.0) <= 1.0 and abs(h_mm - 297.0) <= 1.0

            f_text = page.get_text("text") or ""
            p_text = pypdf_reader.pages[idx].extract_text() or ""
            fitz_pages_text.append(f_text)
            pypdf_pages_text.append(p_text)

            imgs = page.get_images(full=True)
            total_embedded_images += len(imgs)

            for font_info in page.get_fonts(full=True):
                xref, _, ftype, basename = font_info[:4]
                font_names.add(basename or f"xref-{xref}")
                if str(ftype).lower() == "type3":
                    type3_xrefs.add(xref)
                else:
                    truetype_cid_xrefs.add(xref)

            for link in page.get_links():
                uri = link.get("uri")
                if uri:
                    actual_urls.add(uri)

            png_name = f"{pdf_path.stem}--p{page_num}.png"
            if png_dir is not None:
                png_dir.mkdir(parents=True, exist_ok=True)
                pix = page.get_pixmap(dpi=150, alpha=False)
                render_path = png_dir / png_name
                pix.save(str(render_path))

                if comparisons_dir is not None:
                    preview_path = ATS01_PRINT_PREVIEW_DIR / f"{fixture['id']}--{template_id}--p{page_num}.png"
                    if preview_path.exists():
                        build_side_by_side_comparison(
                            preview_path,
                            render_path,
                            comparisons_dir / f"cmp--{png_name}",
                            f"Print Preview (Paged.js) | {fixture['id']} / {template_id} | P{page_num}",
                            f"ATS-04 Verified PDF | {fixture['id']} / {template_id} | P{page_num}",
                        )

            page_metrics.append(
                {
                    "page": page_num,
                    "mm": [w_mm, h_mm],
                    "isA4Portrait": is_a4_portrait,
                    "fitzChars": len(normalize_nfc_whitespace(f_text)),
                    "pypdfChars": len(normalize_nfc_whitespace(p_text)),
                    "embeddedImages": len(imgs),
                    "pngFile": png_name if png_dir is not None else None,
                }
            )

    fitz_joined = "\n".join(fitz_pages_text)
    pypdf_joined = "\n".join(pypdf_pages_text)
    if extracted_dir is not None:
        extracted_dir.mkdir(parents=True, exist_ok=True)
        (extracted_dir / f"{pdf_path.stem}.txt").write_text(
            f"=== PyMuPDF ===\n{fitz_joined}\n\n=== pypdf ===\n{pypdf_joined}\n",
            encoding="utf-8",
        )

    expected_model = build_expected_model(fixture["document"], template_id)
    tokens = fixture.get("mustContain") or derive_default_tokens(fixture["document"])
    fitz_report = verify_engine_extraction("PyMuPDF", fitz_joined, expected_model, tokens)
    pypdf_report = verify_engine_extraction("pypdf", pypdf_joined, expected_model, tokens)

    expected_urls = set(expected_model["expectedUrls"])
    missing_urls = sorted(expected_urls - actual_urls)
    unexpected_urls = sorted(actual_urls - expected_urls)
    hyperlinks_exact_ok = len(missing_urls) == 0 and len(unexpected_urls) == 0

    all_inter_fonts = len(font_names) > 0 and all("Inter" in name for name in font_names)
    fonts_ok = len(type3_xrefs) == 0 and len(truetype_cid_xrefs) >= 1 and all_inter_fonts
    all_a4 = len(page_metrics) > 0 and all(p["isA4Portrait"] for p in page_metrics)
    all_pages_non_empty = len(page_metrics) > 0 and all(
        p["fitzChars"] > 0 and p["pypdfChars"] > 0 for p in page_metrics
    )
    min_pages = fixture.get("expectedMinPages", 1)
    max_pages = fixture.get("expectedMaxPages", 10)
    page_count_in_range = min_pages <= len(page_metrics) <= max_pages

    passed = (
        all_a4
        and page_count_in_range
        and all_pages_non_empty
        and total_embedded_images == 0
        and fonts_ok
        and hyperlinks_exact_ok
        and fitz_report["puaCharCount"] == 0
        and pypdf_report["puaCharCount"] == 0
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
        "expectedPagesRange": [min_pages, max_pages],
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


def verify_matrix_directory(
    pdf_dir: Path,
    fixtures_list: list[dict],
    out_json: Path,
    extracted_dir: Path | None = None,
    png_dir: Path | None = None,
    comparisons_dir: Path | None = None,
    required_templates: tuple[str, ...] = EXPECTED_TEMPLATE_IDS,
) -> tuple[dict, int]:
    """Kiểm chứng đầy đủ ma trận (fixture x template); trả exit code 1 nếu thiếu bất kỳ tổ hợp bắt buộc nào."""
    fixtures_map = {f["id"]: f for f in fixtures_list}
    expected_pairs = {(f["id"], tpl) for f in fixtures_list for tpl in required_templates}
    pdf_files = sorted(pdf_dir.glob("*.pdf"))

    if not pdf_files:
        summary = {
            "environment": collect_python_environment(),
            "totalPdfs": 0,
            "expectedMatrixCount": len(expected_pairs),
            "passedCount": 0,
            "missingMatrixPairs": sorted([f"{fid}--{tpl}" for fid, tpl in expected_pairs]),
            "unexpectedMatrixFiles": [],
            "allPassed": False,
            "reports": [],
        }
        out_json.parent.mkdir(parents=True, exist_ok=True)
        out_json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        return summary, 1

    reports = []
    seen_pairs: set[tuple[str, str]] = set()
    unexpected_files: list[str] = []

    for pdf_path in pdf_files:
        parts = pdf_path.stem.split("--")
        if len(parts) != 2 or parts[0] not in fixtures_map or parts[1] not in TEMPLATE_LABELS:
            unexpected_files.append(pdf_path.name)
            continue
        fixture_id, template_id = parts[0], parts[1]
        seen_pairs.add((fixture_id, template_id))
        reports.append(
            inspect_pdf_file(
                pdf_path,
                fixtures_map[fixture_id],
                template_id,
                extracted_dir=extracted_dir,
                png_dir=png_dir,
                comparisons_dir=comparisons_dir,
            )
        )

    missing_pairs = sorted([f"{fid}--{tpl}" for fid, tpl in (expected_pairs - seen_pairs)])
    passed_count = sum(1 for r in reports if r["passed"])
    all_passed = (
        len(missing_pairs) == 0
        and len(unexpected_files) == 0
        and len(reports) == len(expected_pairs)
        and passed_count == len(reports)
    )

    summary = {
        "environment": collect_python_environment(),
        "totalPdfs": len(reports),
        "expectedMatrixCount": len(expected_pairs),
        "passedCount": passed_count,
        "missingMatrixPairs": missing_pairs,
        "unexpectedMatrixFiles": unexpected_files,
        "allPassed": all_passed,
        "reports": reports,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return summary, (0 if all_passed else 1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiểm chứng PDF ATS-04 có thể tái lập trên cả ma trận và tệp đơn.")
    parser.add_argument("--pdf-dir", type=Path)
    parser.add_argument("--fixtures-json", type=Path)
    parser.add_argument("--single-pdf", type=Path)
    parser.add_argument("--document-json", type=Path)
    parser.add_argument("--template-id", type=str)
    parser.add_argument("--out-json", type=Path, required=True)
    parser.add_argument("--extracted-dir", type=Path, default=None)
    parser.add_argument("--png-dir", type=Path, default=None)
    parser.add_argument("--comparisons-dir", type=Path, default=None)
    args = parser.parse_args()

    if args.single_pdf is not None:
        if args.document_json is None or not args.template_id:
            print("[ATS-04 Verify] FAIL: --single-pdf yêu cầu --document-json và --template-id.", file=sys.stderr)
            return 1
        doc_payload = json.loads(args.document_json.read_text(encoding="utf-8"))
        fixture = {
            "id": doc_payload.get("id", args.single_pdf.stem),
            "expectedMinPages": doc_payload.get("expectedMinPages", 1),
            "expectedMaxPages": doc_payload.get("expectedMaxPages", 10),
            "mustContain": doc_payload.get("mustContain", []),
            "document": doc_payload["document"] if "document" in doc_payload else doc_payload,
        }
        report = inspect_pdf_file(
            args.single_pdf,
            fixture,
            args.template_id,
            extracted_dir=args.extracted_dir,
            png_dir=args.png_dir,
            comparisons_dir=args.comparisons_dir,
        )
        summary = {
            "environment": collect_python_environment(),
            "allPassed": bool(report["passed"]),
            "report": report,
        }
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        print(
            f"[{'PASS' if report['passed'] else 'FAIL'}] single={report['file']} | p={report['pageCount']} "
            f"fitzFull={report['fitz']['fullTextExactMatch']}({report['fitz']['charCount']}/{report['fitz']['expectedCharCount']}) "
            f"pypdfFull={report['pypdf']['fullTextExactMatch']}({report['pypdf']['charCount']}/{report['pypdf']['expectedCharCount']}) "
            f"pua=({report['fitz']['puaCharCount']},{report['pypdf']['puaCharCount']})"
        )
        return 0 if report["passed"] else 1

    if args.pdf_dir is None or args.fixtures_json is None:
        print("[ATS-04 Verify] FAIL: Cần --pdf-dir + --fixtures-json hoặc --single-pdf.", file=sys.stderr)
        return 1

    fixtures_list = json.loads(args.fixtures_json.read_text(encoding="utf-8"))
    summary, code = verify_matrix_directory(
        args.pdf_dir,
        fixtures_list,
        args.out_json,
        extracted_dir=args.extracted_dir,
        png_dir=args.png_dir,
        comparisons_dir=args.comparisons_dir,
    )
    for r in summary["reports"]:
        status = "PASS" if r["passed"] else "FAIL"
        print(
            f"[{status}] {r['file']} | p={r['pageCount']} a4={r['allPagesA4Portrait']} "
            f"bytes={r['pdfBytes']} t3={r['type3FontCount']} cid={r['trueTypeOrCidFontCount']} "
            f"fitzFull={r['fitz']['fullTextExactMatch']} pypdfFull={r['pypdf']['fullTextExactMatch']} "
            f"compat=(fitz:{r['fitz']['separatorWhitespaceCompatMatch']},pypdf:{r['pypdf']['separatorWhitespaceCompatMatch']}) "
            f"pua=({r['fitz']['puaCharCount']},{r['pypdf']['puaCharCount']})"
        )
    if summary["missingMatrixPairs"]:
        print(f"[ATS-04 Verify] FAIL: Thiếu tổ hợp ma trận bắt buộc: {summary['missingMatrixPairs']}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
