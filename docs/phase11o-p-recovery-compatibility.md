# Phase 11O–P: recovery compatibility characterization

The source candidate identified in Phase 11M–N is not equivalent to the
current main-branch standalone recovery worker. A source comparison found:

| Concern | Historical source candidate (PR #44) | Main standalone source |
|---|---|---|
| Attempt limit | Delivery requires an explicit canonical string 1–5; queue claim and retry use this limit | Queue claim and retry use a fixed limit of five; explicit setting is ignored |
| Redirect behavior | Manual rejection through non-success status | Fetch rejects redirects |
| Error diagnostics | Sanitized HTTP status or error kind | Generic rejection or transport failure |
| Legacy evidence guard | Not implemented | Optional, disabled unless expressly enabled; does not resolve a post-claim race |
| Expired lease quarantine | Preserved even with delivery disabled | Preserved even with delivery disabled |

The first difference is a release blocker: substituting the current repository
artifact may permit delivery when the deployed historical artifact would not,
or attempt another delivery beyond an explicitly lower operator limit. It is
not evidence that such delivery has occurred. The current production setting
is not disclosed or claimed here.

The new isolated characterization tests load the actual main standby Worker
with synthetic in-memory SQLite, canonical onboarding/queue SQL, fake env
values, and an unconditional mock fetch. They record that the missing, malformed,
and already-exhausted explicit budget does not prevent a mock attempt in the
repository candidate. They also preserve the distinction between disabled
delivery (quarantine only) and disabled recovery (neither).

These tests describe known drift, not correct target behavior. A future
candidate must deliberately retain the historical explicit bounded budget,
maintain current disabled-path behavior, and preserve ambiguity quarantine.
The separate cross-writer claim gate remains necessary. Do not merge PR #44
wholesale, deploy the current repository dashboard file as a replacement, or
enable guards on the strength of these tests. No production change or provider
request occurred.
