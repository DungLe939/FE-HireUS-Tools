# Unit tests cho verifier ATS-04: kiểm tra strict vs separator-compat, không che lỗi dính từ,
# kiểm tra đủ tổ hợp ma trận 3x3 và kiểm chứng chế độ --single-pdf cho UI exports.

import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("verify_pdfs_ats04", SCRIPTS_DIR / "verify-pdfs-ats04.py")
assert SPEC is not None and SPEC.loader is not None
verifier = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verifier)


# Đổi tên module import hợp lệ khi chạy từ CLI unittest.
class TestVerifyPdfsAts04(unittest.TestCase):
    def _sample_expected_model(self) -> dict:
        doc = {
            "personalInfo": {
                "fullName": "Nguyễn Minh An",
                "headline": "Kỹ sư Phần mềm",
                "email": "an@example.test",
                "phone": "0901234567",
                "location": "TP. Hồ Chí Minh",
            },
            "summary": "Xây dựng ứng dụng web ổn định.",
            "education": [],
            "experience": [],
            "projects": [],
            "skills": [
                {"id": "s1", "name": "TypeScript"},
                {"id": "s2", "name": "PostgreSQL"},
            ],
            "links": [],
            "achievements": [],
        }
        return verifier.build_expected_model(doc, "modern-clean")

    def test_strict_vs_separator_compat_only_allows_bullet_and_middot(self) -> None:
        # Khác khoảng trắng quanh '·' hoặc '•': strict=False nhưng separatorWhitespaceCompatMatch=True.
        model = self._sample_expected_model()
        no_space_around_sep = (
            model["expectedFullText"]
            .replace(" · ", "·")
            .replace(" • ", "•")
        )
        res = verifier.verify_engine_extraction("pypdf", no_space_around_sep, model, ["Nguyễn Minh An"])
        self.assertFalse(res["fullTextExactMatch"])
        self.assertTrue(res["separatorWhitespaceCompatMatch"])

    def test_merged_words_still_fail_both_strict_and_compat(self) -> None:
        # Lỗi dính từ bình thường tuyệt đối không được vượt qua cả strict lẫn compat.
        model = self._sample_expected_model()
        merged_words = model["expectedFullText"].replace("Nguyễn Minh An", "NguyễnMinh An")
        res = verifier.verify_engine_extraction("pypdf", merged_words, model, ["Kỹ sư Phần mềm"])
        self.assertFalse(res["fullTextExactMatch"])
        self.assertFalse(res["separatorWhitespaceCompatMatch"])

    def test_out_of_order_segments_fail_reading_order(self) -> None:
        # Đảo thứ tự nội dung phải làm fullReadingOrderOk=False.
        model = self._sample_expected_model()
        swapped = model["expectedFullText"].replace(
            "Xây dựng ứng dụng web ổn định.",
            "",
        ) + " Xây dựng ứng dụng web ổn định."
        res = verifier.verify_engine_extraction("PyMuPDF", swapped, model, [])
        self.assertFalse(res["fullReadingOrderOk"])
        self.assertFalse(res["fullTextExactMatch"])

    def test_missing_matrix_combination_fails_with_exit_code_1(self) -> None:
        # Thư mục chỉ có 8/9 tệp (thiếu 1 tổ hợp) bắt buộc phải thất bại với exit code 1.
        ats03_pdf_dir = Path(r"D:\Frontend\output\ats-03-verification\pdfs\real-e2e")
        fixtures_json = Path(r"D:\Frontend\output\ats-02-implementation\inter-gate-fixtures.json")
        if not ats03_pdf_dir.exists() or not fixtures_json.exists():
            self.skipTest("Không có thư mục PDF ATS-03 để thử cắt 8/9.")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            subset_dir = tmp_path / "pdfs"
            subset_dir.mkdir()
            all_pdfs = sorted(ats03_pdf_dir.glob("*.pdf"))
            for pdf in all_pdfs[:-1]:
                shutil.copy2(pdf, subset_dir / pdf.name)

            out_json = tmp_path / "out.json"
            fixtures = json.loads(fixtures_json.read_text(encoding="utf-8"))
            summary, code = verifier.verify_matrix_directory(subset_dir, fixtures, out_json)
            self.assertEqual(code, 1)
            self.assertFalse(summary["allPassed"])
            self.assertEqual(len(summary["missingMatrixPairs"]), 1)
            self.assertIn("dependencies", summary["environment"])

    def test_single_pdf_cli_passes_real_ui_saved_pdf(self) -> None:
        # Kiểm chứng CLI --single-pdf đối với PDF thật từ UI ATS-03 và ghi rõ version thư viện Python.
        ui_pdf = Path(r"D:\Frontend\output\ats-03-verification\pdfs\real-e2e-ui-saved.pdf")
        fixtures_json = Path(r"D:\Frontend\output\ats-02-implementation\inter-gate-fixtures.json")
        if not ui_pdf.exists() or not fixtures_json.exists():
            self.skipTest("Không có PDF UI ATS-03.")

        fixtures = json.loads(fixtures_json.read_text(encoding="utf-8"))
        en_fixture = fixtures[0]
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            doc_json = tmp_path / "doc.json"
            out_json = tmp_path / "single.json"
            doc_json.write_text(json.dumps(en_fixture, ensure_ascii=False), encoding="utf-8")

            proc = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS_DIR / "verify-pdfs-ats04.py"),
                    "--single-pdf",
                    str(ui_pdf),
                    "--document-json",
                    str(doc_json),
                    "--template-id",
                    "modern-clean",
                    "--out-json",
                    str(out_json),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            payload = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertTrue(payload["allPassed"])
            self.assertTrue(payload["report"]["fitz"]["fullTextExactMatch"])
            self.assertTrue(payload["report"]["pypdf"]["fullTextExactMatch"])
            self.assertEqual(payload["report"]["fitz"]["puaCharCount"], 0)
            self.assertEqual(payload["report"]["pypdf"]["puaCharCount"], 0)
            self.assertIn("pymupdf", payload["environment"]["dependencies"])


if __name__ == "__main__":
    unittest.main()
