// Offline post-replay inspection only. Inventory and checkpoint must come from
// trusted, independent sources. Never copy a checkpoint out of the backup.
import {createHash} from 'node:crypto';

export function ledgerDigest({business,version,deleted}) {
  return createHash('sha256').update(JSON.stringify([business,version,deleted])).digest('hex');
}

export const stores = Object.freeze(['active','legacy','revisions','accounts','providers','backups']);
const valid = n => Number.isSafeInteger(n) && n>0;
const quarantine = () => ({state:'quarantined',signal:'restore_incident'});

// Each list contains opaque subject keys still accessible after replay.
// A retained, restricted archive must remain outside the serving inventory.
export function inspectRecovery(checkpoint,ledger,inventory) {
  if (!valid(checkpoint?.business) || !valid(checkpoint.version) ||
      ledger?.business!==checkpoint.business || ledger.version!==checkpoint.version ||
      inventory?.business!==checkpoint.business || inventory.version!==checkpoint.version ||
      !Array.isArray(ledger.deleted) || !Array.from(ledger.deleted).every(valid) ||
      !Number.isSafeInteger(checkpoint.count) || ledger.deleted.length!==checkpoint.count ||
      new Set(ledger.deleted).size!==checkpoint.count || ledgerDigest(ledger)!==checkpoint.digest ||
      !inventory.stores || Object.keys(inventory.stores).length!==stores.length)
    return quarantine();
  const removed=new Set(ledger.deleted);
  for(const store of stores){
    const entries=inventory.stores[store];
    if (!Array.isArray(entries) || !Array.from(entries).every(valid) || entries.some(key=>removed.has(key)))
      return quarantine();
  }
  return {state:'awaiting_independent_review'};
}
