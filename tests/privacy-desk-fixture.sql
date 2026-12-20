-- Fictional, disposable SQLite only. No deployment or historical backfill.
CREATE TABLE desk_cases(
  ref TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('export','erase','correct','restrict','object','access')),
  received INTEGER NOT NULL, due INTEGER CHECK(due>=received),
  account INTEGER REFERENCES ape_customer_accounts(id), business INTEGER REFERENCES ape_businesses(id),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','prepared','released','closed')),
  preparer INTEGER, reviewer INTEGER, digest TEXT, CHECK(preparer IS NULL OR reviewer IS NULL OR preparer<>reviewer)
) STRICT;
CREATE TRIGGER preserve_intake BEFORE UPDATE ON desk_cases
WHEN NEW.received<>OLD.received OR NEW.kind<>OLD.kind OR NEW.ref<>OLD.ref
  OR (OLD.due IS NOT NULL AND (NEW.due IS NULL OR NEW.due>OLD.due))
  OR (OLD.account IS NOT NULL AND (NEW.account IS NOT OLD.account OR NEW.business IS NOT OLD.business))
BEGIN SELECT RAISE(ABORT,'case history'); END;
-- These attestations represent independently verified records in the trusted fixture.
CREATE TABLE desk_authority(
  ref TEXT PRIMARY KEY REFERENCES desk_cases(ref), account INTEGER NOT NULL, business INTEGER NOT NULL,
  verified_until INTEGER NOT NULL, mandate_until INTEGER NOT NULL, hold INTEGER CHECK(hold IN(0,1))
) STRICT;
CREATE TABLE desk_staff(
  principal INTEGER PRIMARY KEY, session_hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('prepare','review'))
) STRICT;
