"""Owner-run exact active Worker source fingerprint; no deployment or invocation.

The credential is entered locally via getpass and never logged, saved, passed
as an argument, or forwarded to a redirect. Responses remain in memory; only
a static result code or SHA-256 and version ID are printed. CI injects fake GETs.
"""
import argparse
import base64
import binascii
import getpass
import hashlib
import json
import re
import sys
import urllib.error
import urllib.request
import warnings

MAX_BYTES = 16 * 1024 * 1024
PREFIX = re.compile(r"[0-9a-f]{8}", re.ASCII)
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.ASCII)
ACCOUNT = re.compile(r"[0-9a-f]{32}", re.ASCII)
WORKER = re.compile(r"[a-z0-9][a-z0-9_-]{0,62}", re.ASCII)
TOKEN = re.compile(r"[A-Za-z0-9_-]{16,256}", re.ASCII)
API_ORIGIN = "https://api.cloudflare.com/client/v4"


class Blocked(Exception):
    """Only static internally generated codes reach stdout."""


def require(ok, code):
    if not ok:
        raise Blocked(code)


def valid(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate_json_key")
        result[key] = value
    return result


def parse_response(raw):
    require(len(raw) <= MAX_BYTES, "response_too_large")
    return json.loads(raw, object_pairs_hook=unique_object)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise Blocked("redirect_refused")


def make_getter(token):
    require(valid(TOKEN, token), "invalid_token_format")
    # No proxy, to prevent credential forwarding to an unexpected proxy.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def get_json(path):
        # Only internally constructed Cloudflare management API GET paths are accepted.
        require(path.startswith("/accounts/") and "\n" not in path and "\r" not in path, "invalid_path")
        req = urllib.request.Request(API_ORIGIN + path, headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/json",
        }, method="GET")
        with opener.open(req, timeout=20) as response:
            return parse_response(response.read(MAX_BYTES + 1))

    return get_json


def result(response):
    require(isinstance(response, dict) and response.get("success") is True, "api_failure")
    payload = response.get("result")
    require(isinstance(payload, dict), "invalid_result")
    return payload


def active_metadata(response):
    # Cloudflare documents that the first deployment is the one serving traffic.
    deployments = result(response).get("deployments")
    require(isinstance(deployments, list) and bool(deployments), "missing_deployment")
    current = deployments[0]
    require(isinstance(current, dict) and valid(UUID, current.get("id")), "invalid_deployment")
    require(current.get("strategy") == "percentage", "unknown_strategy")
    versions = current.get("versions")
    require(isinstance(versions, list) and len(versions) == 1, "split_or_unknown_traffic")
    v = versions[0]
    require(isinstance(v, dict) and v.get("percentage") == 100, "not_full_traffic")
    version = v.get("version_id")
    require(valid(UUID, version), "invalid_active_version")
    return current["id"], version


def active(response, expected):
    deployment_id, version = active_metadata(response)
    require(version == expected, "wrong_active_version")
    return deployment_id


def fingerprint(response, expected):
    version = result(response)
    require(version.get("id") == expected, "wrong_source_version")
    modules = version.get("modules")
    require(isinstance(modules, list) and len(modules) == 1, "not_single_module")
    module = modules[0]
    require(isinstance(module, dict), "invalid_module")
    name = module.get("name")
    require(isinstance(name, str) and bool(name) and version.get("main_module") == name, "main_module_mismatch")
    kind = module.get("content_type")
    require(isinstance(kind, str) and kind in {"application/javascript+module", "application/javascript", "text/javascript"},
            "unsupported_module_type")
    encoded = module.get("content_base64")
    require(isinstance(encoded, str) and bool(encoded) and len(encoded) <= MAX_BYTES, "missing_module_content")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        raise Blocked("invalid_module_encoding") from None
    require(bool(content) and base64.b64encode(content).decode("ascii") == encoded, "noncanonical_module_encoding")
    return hashlib.sha256(content).hexdigest()


def collect_pinned(get_json, account, worker, expected, prefix_only):
    require(valid(ACCOUNT, account), "invalid_account")
    require(valid(WORKER, worker), "invalid_worker")
    require(valid(PREFIX if prefix_only else UUID, expected), "invalid_expected_version")
    deployments = f"/accounts/{account}/workers/scripts/{worker}/deployments"
    before, version = active_metadata(get_json(deployments))
    require((version.startswith(expected) if prefix_only else version == expected), "wrong_active_version")
    # Even in the prefix mode, pin an exact full UUID from the first management read.
    exact = f"/accounts/{account}/workers/workers/{worker}/versions/{version}?include=modules"
    digest = fingerprint(get_json(exact), version)
    after = active(get_json(deployments), version)
    require(before == after, "deployment_changed")
    summary = {"status": "fingerprint_collected", "version": version, "module_count": 1, "source_sha256": digest}
    if prefix_only:
        # A displayed 8-character prefix is weaker independent evidence than a full UUID.
        summary["status"] = "fingerprint_collected_prefix_observed"
        summary["observed_prefix"] = expected
    return summary


def collect(get_json, account, worker, expected):
    return collect_pinned(get_json, account, worker, expected, False)


def collect_from_prefix(get_json, account, worker, prefix):
    return collect_pinned(get_json, account, worker, prefix, True)


def main():
    parser = argparse.ArgumentParser(description="Read-only owner-side Worker fingerprint (no invocation).")
    parser.add_argument("--account", required=True)
    parser.add_argument("--worker", required=True)
    expected = parser.add_mutually_exclusive_group(required=True)
    expected.add_argument("--version", help="Independently observed full active UUID")
    expected.add_argument("--version-prefix", help="Independently observed eight-character active dashboard prefix")
    args = parser.parse_args()
    try:
        require(valid(ACCOUNT, args.account), "invalid_account")
        require(valid(WORKER, args.worker), "invalid_worker")
        require(valid(UUID, args.version) if args.version is not None else valid(PREFIX, args.version_prefix), "invalid_expected_version")
        require(sys.stdin.isatty(), "interactive_terminal_required")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            token = getpass.getpass("Cloudflare individual Worker content read-only token (hidden): ")
        getter = make_getter(token)
        if args.version is not None:
            summary = collect(getter, args.account, args.worker, args.version)
        else:
            summary = collect_from_prefix(getter, args.account, args.worker, args.version_prefix)
    except Blocked as exc:
        print(json.dumps({"status": "blocked", "reason": str(exc)}))
        return 2
    except (getpass.GetPassWarning, urllib.error.URLError, TimeoutError, OSError, ValueError, UnicodeError, RecursionError, EOFError, KeyboardInterrupt):
        print(json.dumps({"status": "blocked", "reason": "request_or_input_failed"}))
        return 2
    print(json.dumps(summary, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
