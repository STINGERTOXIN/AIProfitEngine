"""Offline byte-parity check for a single-module Cloudflare Worker response.

This never authenticates, calls a network, writes source, or prints raw API data.
The expected UUID must be independently obtained from the active deployment.
"""
import argparse
import base64
import binascii
import hashlib
import json
import re
import sys
from pathlib import Path

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.ASCII)
MAX_EXPORT = 16 * 1024 * 1024
CONTENT_TYPES = {"application/javascript+module", "application/javascript", "text/javascript"}


class EvidenceError(Exception):
    pass


def require(ok, code):
    if not ok:
        raise EvidenceError(code)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def verify(response, active_version, reviewed):
    """Return digests only; reject incomplete, wrong-version or multi-module evidence."""
    require(isinstance(active_version, str) and UUID.fullmatch(active_version), "invalid_expected_version")
    require(isinstance(reviewed, bytes) and bool(reviewed), "empty_reviewed_source")
    require(isinstance(response, dict) and response.get("success") is True, "api_failure")
    result = response.get("result")
    require(isinstance(result, dict), "invalid_result")
    require(result.get("id") == active_version, "wrong_version")
    modules = result.get("modules")
    require(isinstance(modules, list) and len(modules) == 1, "not_single_module")
    module = modules[0]
    require(isinstance(module, dict), "invalid_module")
    name = module.get("name")
    require(isinstance(name, str) and bool(name) and result.get("main_module") == name, "main_module_mismatch")
    content_type = module.get("content_type")
    require(isinstance(content_type, str) and content_type in CONTENT_TYPES, "unsupported_module_type")
    encoded = module.get("content_base64")
    require(isinstance(encoded, str) and bool(encoded) and len(encoded) <= MAX_EXPORT, "missing_module_content")
    try:
        source = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        raise EvidenceError("invalid_module_encoding") from None
    require(bool(source) and base64.b64encode(source).decode("ascii") == encoded, "noncanonical_module_encoding")
    return {
        "status": "byte_match" if source == reviewed else "byte_mismatch",
        "version": active_version,
        "module_count": 1,
        "deployed_sha256": sha256(source),
        "reviewed_sha256": sha256(reviewed),
    }


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate_json_key")
        result[key] = value
    return result


def parse_export(data):
    require(len(data) <= MAX_EXPORT, "export_too_large")
    return json.loads(data, object_pairs_hook=unique_object)


def main():
    parser = argparse.ArgumentParser(description="Offline single-module version byte comparison; no network.")
    parser.add_argument("--version", required=True, help="Full active version UUID, not latest or an eight-character prefix.")
    parser.add_argument("--reviewed", required=True, type=Path, help="Reviewed standalone source file from a pinned checkout.")
    parser.add_argument("--export", required=True, type=Path, help="Private JSON from exact version GET with include=modules.")
    args = parser.parse_args()
    try:
        with args.export.open("rb") as f:
            response = parse_export(f.read(MAX_EXPORT + 1))
        with args.reviewed.open("rb") as f:
            reviewed = f.read(MAX_EXPORT + 1)
        require(len(reviewed) <= MAX_EXPORT, "reviewed_source_too_large")
        summary = verify(response, args.version, reviewed)
    except EvidenceError as exc:
        print(json.dumps({"status": "blocked", "reason": str(exc)}))
        return 2
    except (OSError, ValueError, UnicodeError, RecursionError):
        print(json.dumps({"status": "blocked", "reason": "invalid_input"}))
        return 2
    print(json.dumps(summary, sort_keys=True))
    return 0 if summary["status"] == "byte_match" else 1


if __name__ == "__main__":
    sys.exit(main())
