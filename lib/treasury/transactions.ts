import 'server-only';
import type { Pool, PoolClient } from 'pg';

export class TreasuryError extends Error {
  constructor(public readonly code: string) { super(code); }
}

export type TransactionTiming = { started?: number; acquireMs?: number };

async function transaction<T>(pool: Pool, mode: 'exclusive' | 'player', execute: (tx: PoolClient) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  if (timing) timing.started = performance.now();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    // KEY SHARE transactions can overlap each other, but still conflict with
    // the legacy FOR UPDATE used by SkyJet, old deployments and migrations.
    // Never upgrade this lock inside a player transaction (deadlock risk).
    const locked = await client.query(mode === 'exclusive'
      ? 'SELECT id FROM demo_treasury WHERE id = 1 FOR UPDATE'
      : 'SELECT id FROM demo_treasury WHERE id = 1 FOR KEY SHARE');
    if (locked.rowCount !== 1) throw new TreasuryError('TREASURY_NOT_INITIALIZED');
    if (timing && mode === 'exclusive') timing.acquireMs = performance.now() - timing.started!;
    const result = await execute(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}


/** Legacy-compatible exclusive transaction; used by SkyJet and config changes. */
export function withTreasuryTransaction<T>(pool: Pool, execute: (tx: PoolClient) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  return transaction(pool, 'exclusive', execute, timing);
}

/** Chicken only: identify the player, then serialize all of that player's work.
 * Other players can proceed concurrently. Do not use for cross-player work.
 * The shared row lock still excludes legacy versions and SkyJet transactions.
 */
export function withPlayerTreasuryTransaction<T>(pool: Pool, identify: (tx: PoolClient) => Promise<string>, execute: (tx: PoolClient, playerId: string) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  return transaction(pool, 'player', async tx => {
    const playerId = await identify(tx);
    // A hash collision can only serialize unrelated players, not mix their data.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 80283719))', [playerId]);
    if (timing) timing.acquireMs = performance.now() - timing.started!;
    return execute(tx, playerId);
  }, timing);
}
