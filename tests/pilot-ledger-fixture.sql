-- Disposable single-merchant sandbox only. No production migration.
CREATE TABLE pilot_orders (
  order_id TEXT PRIMARY KEY NOT NULL,
  checkout_id TEXT NOT NULL UNIQUE,
  business_id INTEGER NOT NULL UNIQUE,
  merchant_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  privacy_version TEXT NOT NULL,
  refund_version TEXT NOT NULL,
  held INTEGER NOT NULL DEFAULT 0 CHECK(held IN (0,1))
);
CREATE TABLE pilot_receipts (
  event_id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES pilot_orders(order_id),
  capture_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('settled','refunded','disputed')),
  occurred_at INTEGER NOT NULL
);
CREATE INDEX pilot_order_receipts ON pilot_receipts(order_id);
CREATE INDEX pilot_capture_receipts ON pilot_receipts(capture_id);
