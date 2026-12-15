// Phase 9G test-only prototype. Not a distributed or production authorization gate.
import { randomUUID } from 'node:crypto';
const stages = new Set([
  'lookup_started','lookup_zero','lookup_one','lookup_multiple','lookup_invalid_shape',
  'account_id_invalid','token_started','token_ready','hash_started','hash_ready',
  'insert_started','insert_zero','insert_one','insert_unexpected','challenge_ready',
  'provider_started','provider_finished'
]);
const labels = new Set([...stages, ...Array.from(stages, s => 'failed_at_'+s)]);
export const classifyLookup = rows => !Array.isArray(rows) ? 'lookup_invalid_shape'
  : rows.length === 0 ? 'lookup_zero' : rows.length === 1 ? 'lookup_one' : 'lookup_multiple';
export const classifyInsert = changes => changes === 0 ? 'insert_zero'
  : changes === 1 ? 'insert_one' : 'insert_unexpected';

// Only one claim per instance. This is deliberately not wired to any network route.
export function createSyntheticGate({ enabled = false, startsAt, expiresAt, now = Date.now, sink = () => {} } = {}) {
  let claimed = false;
  const active = () => {
    const t = now();
    return enabled === true && Number.isSafeInteger(startsAt) &&
      Number.isSafeInteger(expiresAt) && expiresAt > startsAt &&
      expiresAt - startsAt <= 900000 && t >= startsAt && t < expiresAt;
  };
  return {
    claim() {
      if (claimed || !active()) return null;
      claimed = true;
      const id = randomUUID();
      let attempts = 0;
      return stage => {
        if (!active() || !labels.has(stage) || attempts >= 24) return;
        attempts++;
        try { sink({ event: 'ape_phase9g_stage', id, stage }); } catch { /* diagnostic-only */ }
      };
    }
  };
}
