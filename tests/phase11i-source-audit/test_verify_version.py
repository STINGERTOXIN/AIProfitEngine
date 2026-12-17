import base64
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from verify_version import EvidenceError, parse_export, verify

VERSION = "43f5b378-0123-4567-89ab-0123456789ab"
OTHER = "7aff4bc5-0123-4567-89ab-0123456789ab"
SOURCE = b"export default { async fetch() { return new Response('synthetic'); } };\n"
SENTINEL = "never-print-fixture-binding-value"


def response(content=SOURCE):
    return {
        "success": True,
        "result": {
            "id": VERSION, "main_module": "worker.js",
            "modules": [{"name": "worker.js", "content_type": "application/javascript+module",
                         "content_base64": base64.b64encode(content).decode("ascii")}],
            "bindings": [{"name": "EXAMPLE", "text": SENTINEL}],
        },
    }


class EvidenceTests(unittest.TestCase):
    def test_byte_match(self):
        result = verify(response(), VERSION, SOURCE)
        self.assertEqual(result["status"], "byte_match")
        self.assertEqual(result["deployed_sha256"], hashlib.sha256(SOURCE).hexdigest())
        self.assertNotIn(SENTINEL, json.dumps(result))

    def test_byte_mismatch_including_newline(self):
        self.assertEqual(verify(response(SOURCE + b"\n"), VERSION, SOURCE)["status"], "byte_mismatch")

    def test_version_mismatch_even_with_identical_source(self):
        r = response()
        r["result"]["id"] = OTHER
        with self.assertRaisesRegex(EvidenceError, "^wrong_version$"):
            verify(r, VERSION, SOURCE)

    def test_full_uuid_required(self):
        for bad in ("latest", VERSION[:8], VERSION.upper(), None):
            with self.subTest(bad=bad), self.assertRaisesRegex(EvidenceError, "^invalid_expected_version$"):
                verify(response(), bad, SOURCE)

    def test_missing_modules_and_extra_module(self):
        for modules in (None, [], response()["result"]["modules"] * 2):
            r = response()
            r["result"]["modules"] = modules
            with self.subTest(modules=modules), self.assertRaisesRegex(EvidenceError, "^not_single_module$"):
                verify(r, VERSION, SOURCE)

    def test_wrong_main_module(self):
        r = response()
        r["result"]["main_module"] = "other.js"
        with self.assertRaisesRegex(EvidenceError, "^main_module_mismatch$"):
            verify(r, VERSION, SOURCE)

    def test_invalid_module(self):
        r = response()
        r["result"]["modules"][0] = None
        with self.assertRaisesRegex(EvidenceError, "^invalid_module$"):
            verify(r, VERSION, SOURCE)

    def test_non_script_module(self):
        r = response()
        r["result"]["modules"][0]["content_type"] = "application/wasm"
        with self.assertRaisesRegex(EvidenceError, "^unsupported_module_type$"):
            verify(r, VERSION, SOURCE)

    def test_bad_base64_missing_and_noncanonical(self):
        for payload in ("!!!", "ZR==", "", None):
            r = response()
            r["result"]["modules"][0]["content_base64"] = payload
            with self.subTest(payload=payload), self.assertRaises(EvidenceError):
                verify(r, VERSION, SOURCE)

    def test_api_failure(self):
        with self.assertRaisesRegex(EvidenceError, "^api_failure$"):
            verify({"success": False, "errors": [{"message": SENTINEL}]}, VERSION, SOURCE)

    def test_duplicate_keys(self):
        with self.assertRaisesRegex(EvidenceError, "^duplicate_json_key$"):
            parse_export(b'{"success":false,"success":true}')

    def test_cli_sanitized_output_and_exit_status(self):
        script = Path(__file__).with_name("verify_version.py")
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            reviewed = tmp / "worker.js"
            reviewed.write_bytes(SOURCE)
            export = tmp / "version.json"
            variants = [(response(), 0), (response(SOURCE + b"\n"), 1),
                        ({"success": False, "errors": [{"message": SENTINEL}]}, 2)]
            for data, expected in variants:
                export.write_text(json.dumps(data), encoding="utf-8")
                proc = subprocess.run([sys.executable, str(script), "--version", VERSION,
                                       "--reviewed", str(reviewed), "--export", str(export)],
                                      capture_output=True, text=True, check=False)
                self.assertEqual(proc.returncode, expected)
                self.assertNotIn(SENTINEL, proc.stdout + proc.stderr)
                self.assertNotIn("synthetic", proc.stdout + proc.stderr)
                self.assertEqual(proc.stderr, "")
                self.assertIn("status", json.loads(proc.stdout))


if __name__ == "__main__":
    unittest.main()
