-- Dedicated trace database ONLY. Never run on ape-subscribers.
CREATE TABLE ape_stage_trace_gate(
 id INTEGER PRIMARY KEY CHECK(id=1), purpose TEXT NOT NULL CHECK(purpose='ape-stage-only-v1'),
 state TEXT NOT NULL CHECK(state IN ('armed','claimed')), starts_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at-starts_at BETWEEN 1 AND 900000),
 trace_id TEXT
);
CREATE TABLE ape_stage_trace_events(
 trace_id TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq BETWEEN 1 AND 24), stage TEXT NOT NULL,
 PRIMARY KEY(trace_id,seq)
);
