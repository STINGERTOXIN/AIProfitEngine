import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from match_fingerprint import compare, MAX_SOURCE_BYTES

SCRIPT = Path(__file__).with_name("match_fingerprint.py")


def digest(value):
    return hashlib.sha256(value).hexdigest()


class FingerprintTests(unittest.TestCase):
    def test_exact(self):
        source = b"export default {};\n"
        self.assertEqual(compare(digest(source), source)["status"], "exact_file_match")

    def test_single_final_lf_removed(self):
        source = b"export default {};\n"
        matched = compare(digest(source[:-1]), source)
        self.assertEqual(matched["status"], "single_final_lf_removed_match_review_required")
        self.assertEqual(matched["reviewed_sha256"], digest(source))

    def test_only_one_byte_removed(self):
        source = b"export default {};\n\n"
        self.assertEqual(compare(digest(source[:-2]), source)["status"], "unmatched")
        self.assertEqual(compare(digest(source[:-1]), source)["status"], "single_final_lf_removed_match_review_required")

    def test_does_not_normalize_crlf(self):
        source = b"// example\r\nexport default {};\r\n"
        self.assertEqual(compare(digest(source.replace(b"\r\n", b"\n")), source)["status"], "unmatched")
        self.assertEqual(compare(digest(source[:-2]), source)["status"], "unmatched")

    def test_no_whitespace_or_bom_normalization(self):
        source = b"\xef\xbb\xbf export default {}; \n"
        self.assertEqual(compare(digest(source[3:]), source)["status"], "unmatched")
        self.assertEqual(compare(digest(source.strip()), source)["status"], "unmatched")

    def test_semantic_difference_not_matched(self):
        source = b"const enabled = false;\n"
        self.assertEqual(compare(digest(b"const enabled = true;"), source)["status"], "unmatched")

    def test_reject_invalid_digest(self):
        for value in (None, "a"*63, "a"*65, "g"*64, "A"*64, "a"*64+"\n"):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "invalid_fingerprint"):
                compare(value, b"source")

    def test_reject_empty_or_oversized_source(self):
        for source in (b"", "text", b"x" * (MAX_SOURCE_BYTES + 1)):
            with self.assertRaisesRegex(ValueError, "invalid_reviewed_source"):
                compare(digest(b"x"), source)

    def test_cli_exit_codes_and_no_source_output(self):
        source = b"// private placeholder\n"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "PRIVATE_FILENAME"
            path.write_bytes(source)
            for fingerprint, expected_code, expected_status in (
                (digest(source), 0, "exact_file_match"),
                (digest(source[:-1]), 1, "single_final_lf_removed_match_review_required"),
                (digest(b"other"), 1, "unmatched"),
                ("private-invalid-input", 2, "blocked"),
            ):
                result = subprocess.run([sys.executable, str(SCRIPT), "--fingerprint", fingerprint,
                                         "--reviewed", str(path)], capture_output=True, text=True, check=False)
                self.assertEqual(result.returncode, expected_code)
                self.assertEqual(json.loads(result.stdout)["status"], expected_status)
                self.assertNotIn("private placeholder", result.stdout + result.stderr)
                self.assertNotIn("PRIVATE_FILENAME", result.stdout + result.stderr)
                self.assertNotIn("private-invalid-input", result.stdout + result.stderr)

    def test_cli_missing_file_blocks_without_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing = str(Path(tmp) / "PRIVATE_FILENAME")
            result = subprocess.run([sys.executable, str(SCRIPT), "--fingerprint", digest(b"source"),
                                     "--reviewed", missing], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)["reason"], "unreadable_reviewed_source")
            self.assertNotIn("PRIVATE_FILENAME", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
