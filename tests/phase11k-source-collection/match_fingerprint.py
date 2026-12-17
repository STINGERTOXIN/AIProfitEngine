"""Compare an owner-observed SHA-256 to exact local reviewed bytes.

A single missing EOF LF is a narrow provenance clue, never an exact file
match or authorization to deploy. No network, credentials or source output.
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

MAX_SOURCE_BYTES = 16 * 1024 * 1024
SHA256 = re.compile(r"[0-9a-f]{64}", re.ASCII)


def compare(observed, reviewed):
    if not isinstance(observed, str) or not SHA256.fullmatch(observed):
        raise ValueError("invalid_fingerprint")
    if not isinstance(reviewed, bytes) or not 0 < len(reviewed) <= MAX_SOURCE_BYTES:
        raise ValueError("invalid_reviewed_source")
    exact = hashlib.sha256(reviewed).hexdigest()
    if observed == exact:
        status = "exact_file_match"
    elif reviewed.endswith(b"\n") and hashlib.sha256(reviewed[:-1]).hexdigest() == observed:
        status = "single_final_lf_removed_match_review_required"
    else:
        status = "unmatched"
    return {"status": status, "reviewed_sha256": exact, "observed_sha256": observed}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fingerprint", required=True, help="Locally observed SHA-256, not an API token.")
    parser.add_argument("--reviewed", required=True, type=Path, help="Pinned reviewed file.")
    args = parser.parse_args()
    try:
        with args.reviewed.open("rb") as source:
            result = compare(args.fingerprint, source.read(MAX_SOURCE_BYTES + 1))
    except ValueError as exc:
        # Do not expose invalid input values, filenames or source.
        reason = str(exc) if str(exc) in {"invalid_fingerprint", "invalid_reviewed_source"} else "invalid_input"
        print(json.dumps({"status": "blocked", "reason": reason}))
        return 2
    except OSError:
        print(json.dumps({"status": "blocked", "reason": "unreadable_reviewed_source"}))
        return 2
    print(json.dumps(result, sort_keys=True))
    # A transformed candidate is informative but must never pass an exact-file gate.
    return 0 if result["status"] == "exact_file_match" else 1


if __name__ == "__main__":
    sys.exit(main())
