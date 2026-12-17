import base64
import hashlib
import getpass
import io
import warnings
import json
import unittest
from unittest.mock import MagicMock, Mock, patch

from collect import Blocked, NoRedirect, collect, collect_from_prefix, make_getter, parse_response, main

ACCOUNT = "a" * 32
WORKER = "synthetic-worker"
VERSION = "12345678-1234-1234-1234-123456789abc"
OTHER = "12345678-1234-1234-1234-123456789abd"
DEPLOYMENT = "87654321-1234-1234-1234-abcdef123456"
SOURCE = b"export default { async fetch() { return new Response('fixture'); } };\n"
TOKEN = "SYNTHETIC_ONLY_TOKEN_DO_NOT_USE"
SECRET = "never-print-this-binding-Canary"


def deployment(version=VERSION, deployment_id=DEPLOYMENT):
    return {"success": True, "result": {"deployments": [
        {"id": deployment_id, "strategy": "percentage", "versions": [{"version_id": version, "percentage": 100}]},
        {"id": OTHER, "strategy": "percentage", "versions": [{"version_id": OTHER, "percentage": 100}]},
    ]}}


def version():
    return {"success": True, "result": {"id": VERSION, "main_module": "index.js",
        "modules": [{"name": "index.js", "content_type": "application/javascript+module",
                     "content_base64": base64.b64encode(SOURCE).decode("ascii")}],
        "bindings": [{"name": "FIXTURE", "text": SECRET}]}}


class CollectionTests(unittest.TestCase):
    def test_three_management_gets(self):
        getter = Mock(side_effect=[deployment(), version(), deployment()])
        summary = collect(getter, ACCOUNT, WORKER, VERSION)
        self.assertEqual(summary, {"status": "fingerprint_collected", "version": VERSION,
                                   "module_count": 1, "source_sha256": hashlib.sha256(SOURCE).hexdigest()})
        self.assertNotIn(SECRET, json.dumps(summary))
        paths = [call.args[0] for call in getter.call_args_list]
        self.assertEqual(paths, [
            f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}/deployments",
            f"/accounts/{ACCOUNT}/workers/workers/{WORKER}/versions/{VERSION}?include=modules",
            f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}/deployments",
        ])

    def test_prefix_pins_full_version_before_exact_source_get(self):
        getter = Mock(side_effect=[deployment(), version(), deployment()])
        summary = collect_from_prefix(getter, ACCOUNT, WORKER, VERSION[:8])
        self.assertEqual(summary, {"status": "fingerprint_collected_prefix_observed", "observed_prefix": VERSION[:8],
                                   "version": VERSION, "module_count": 1, "source_sha256": hashlib.sha256(SOURCE).hexdigest()})
        self.assertIn(f"/versions/{VERSION}?include=modules", getter.call_args_list[1].args[0])
        self.assertEqual(getter.call_count, 3)
        self.assertNotIn(SECRET, json.dumps(summary))

    def test_prefix_mismatch_rejects_before_source(self):
        getter = Mock(return_value=deployment())
        with self.assertRaisesRegex(Blocked, "^wrong_active_version$"):
            collect_from_prefix(getter, ACCOUNT, WORKER, "deadbeef")
        self.assertEqual(getter.call_count, 1)

    def test_prefix_second_read_detects_different_full_version_with_same_prefix(self):
        getter = Mock(side_effect=[deployment(), version(), deployment(OTHER)])
        with self.assertRaisesRegex(Blocked, "^wrong_active_version$"):
            collect_from_prefix(getter, ACCOUNT, WORKER, VERSION[:8])
        self.assertEqual(getter.call_count, 3)

    def test_prefix_same_version_different_deployment_blocks(self):
        with self.assertRaisesRegex(Blocked, "^deployment_changed$"):
            collect_from_prefix(Mock(side_effect=[deployment(), version(), deployment(deployment_id=OTHER)]),
                                ACCOUNT, WORKER, VERSION[:8])

    def test_prefix_rejects_invalid_full_uuid_from_api(self):
        getter = Mock(return_value=deployment(VERSION[:8] + "-malformed"))
        with self.assertRaisesRegex(Blocked, "^invalid_active_version$"):
            collect_from_prefix(getter, ACCOUNT, WORKER, VERSION[:8])
        self.assertEqual(getter.call_count, 1)

    def test_prefix_validation_does_not_make_any_requests(self):
        for prefix in ("", "1234", VERSION, "12345678/../", "DEADBEEF", None):
            getter = Mock()
            with self.assertRaisesRegex(Blocked, "^invalid_expected_version$"):
                collect_from_prefix(getter, ACCOUNT, WORKER, prefix)
            getter.assert_not_called()

    def test_prefix_cli_hides_token_and_emits_only_digest_summary(self):
        argv = ["collect.py", "--account", ACCOUNT, "--worker", WORKER, "--version-prefix", VERSION[:8]]
        with patch("sys.argv", argv), patch("sys.stdin.isatty", return_value=True), \
             patch("collect.getpass.getpass", return_value=TOKEN), \
             patch("collect.make_getter", return_value=Mock(side_effect=[deployment(), version(), deployment()])), \
             patch("sys.stdout", new_callable=io.StringIO) as stdout:
            self.assertEqual(main(), 0)
            result = json.loads(stdout.getvalue())
            self.assertEqual(result["version"], VERSION)
            self.assertEqual(result["status"], "fingerprint_collected_prefix_observed")
            self.assertNotIn(TOKEN, stdout.getvalue())
            self.assertNotIn(SECRET, stdout.getvalue())

    def test_wrong_active_blocks_before_source(self):
        getter = Mock(return_value=deployment(OTHER))
        with self.assertRaisesRegex(Blocked, "^wrong_active_version$"):
            collect(getter, ACCOUNT, WORKER, VERSION)
        self.assertEqual(getter.call_count, 1)

    def test_split_traffic_blocks(self):
        r = deployment()
        r["result"]["deployments"][0]["versions"].append({"version_id": OTHER, "percentage": 1})
        with self.assertRaisesRegex(Blocked, "^split_or_unknown_traffic$"):
            collect(Mock(return_value=r), ACCOUNT, WORKER, VERSION)

    def test_partial_traffic_blocks(self):
        r = deployment()
        r["result"]["deployments"][0]["versions"][0]["percentage"] = 50
        with self.assertRaisesRegex(Blocked, "^not_full_traffic$"):
            collect(Mock(return_value=r), ACCOUNT, WORKER, VERSION)

    def test_rollout_changes_during_check(self):
        getter = Mock(side_effect=[deployment(), version(), deployment(deployment_id=OTHER)])
        with self.assertRaisesRegex(Blocked, "^deployment_changed$"):
            collect(getter, ACCOUNT, WORKER, VERSION)

    def test_wrong_source_version_never_reports_digest(self):
        r = version()
        r["result"]["id"] = OTHER
        with self.assertRaisesRegex(Blocked, "^wrong_source_version$"):
            collect(Mock(side_effect=[deployment(), r]), ACCOUNT, WORKER, VERSION)

    def test_source_ambiguity_blocks(self):
        r = version()
        r["result"]["modules"] *= 2
        with self.assertRaisesRegex(Blocked, "^not_single_module$"):
            collect(Mock(side_effect=[deployment(), r]), ACCOUNT, WORKER, VERSION)

    def test_bad_path_components_never_call_getter(self):
        for account, worker, expected in ((ACCOUNT, "../other", VERSION), ("a/b", WORKER, VERSION),
                                          (ACCOUNT, WORKER, "latest"), (ACCOUNT, WORKER, VERSION[:8])):
            getter = Mock()
            with self.assertRaises(Blocked):
                collect(getter, account, worker, expected)
            getter.assert_not_called()

    def test_api_failure_is_static(self):
        with self.assertRaisesRegex(Blocked, "^api_failure$"):
            collect(Mock(return_value={"success": False, "errors": [{"message": SECRET}]}), ACCOUNT, WORKER, VERSION)

    def test_duplicate_keys(self):
        with self.assertRaisesRegex(Blocked, "^duplicate_json_key$"):
            parse_response(b'{"success":false,"success":true}')

    def test_no_redirect(self):
        with self.assertRaisesRegex(Blocked, "^redirect_refused$"):
            NoRedirect().redirect_request(None, None, 302, "", {}, "https://elsewhere.invalid")

    def test_getter_uses_fixed_https_host_and_get_only(self):
        opener = MagicMock()
        response = opener.open.return_value.__enter__.return_value
        response.read.return_value = b'{"success":true,"result":{}}'
        with patch("collect.urllib.request.build_opener", return_value=opener):
            getter = make_getter(TOKEN)
            getter(f"/accounts/{ACCOUNT}/workers/scripts/{WORKER}/deployments")
            req = opener.open.call_args.args[0]
            self.assertEqual(req.full_url, f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/scripts/{WORKER}/deployments")
            self.assertEqual(req.get_method(), "GET")
            self.assertEqual(req.get_header("Authorization"), "Bearer " + TOKEN)
            self.assertIsNone(req.data)

    def test_echo_fallback_warning_blocks_before_network(self):
        argv = ["collect.py", "--account", ACCOUNT, "--worker", WORKER, "--version", VERSION]
        def echo_fallback(_prompt):
            warnings.warn("echo fallback", getpass.GetPassWarning)
            return TOKEN
        with patch("sys.argv", argv), patch("sys.stdin.isatty", return_value=True), \
             patch("collect.getpass.getpass", side_effect=echo_fallback), \
             patch("collect.make_getter") as getter, patch("sys.stdout", new_callable=io.StringIO) as stdout:
            self.assertEqual(main(), 2)
            getter.assert_not_called()
            self.assertNotIn(TOKEN, stdout.getvalue())

    def test_credential_format_rejects_injection_before_network(self):
        with patch("collect.urllib.request.build_opener") as build:
            with self.assertRaisesRegex(Blocked, "^invalid_token_format$"):
                make_getter("bad\r\nAuthorization: injected")
            build.assert_not_called()


if __name__ == "__main__":
    unittest.main()
