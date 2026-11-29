import 'server-only';
import type { Pool, PoolClient } from 'pg';

export class TreasuryError extends Error {
  constructor(public readonly code: string) { super(code); }
}

export type DiagnosticPhase = 'REQUEST'|'SCHEDULE_INIT'|'SCHEMA_INIT'|'POOL'|'BEGIN'|'TREASURY_LOCK'|'IDENTIFY'|'PLAYER_LOCK'|'SCHEDULE'|'SNAPSHOT'|'ACTION'|'ACTION_PRIOR'|'WALLET_INIT'|'SETTLEMENT_CLAIM'|'SETTLEMENT_LOCK'|'SETTLEMENT_APPLY'|'SNAPSHOT_READ'|'ACTION_SAVE'|'COMMIT'|'LOAD_CONTROL';
export type TransactionTiming = { phase?:DiagnosticPhase; phaseSince?:number; phaseMs?:Partial<Record<DiagnosticPhase,number>>; holdMs?:number; rollbackFailed?:boolean; started?: number; acquireMs?: number; poolMs?: number; rowMs?: number; playerMs?: number; scheduleMs?: number; poolFresh?: boolean; poolFailure?: 'POOL_QUEUE_TIMEOUT'|'POOL_CONNECT_TIMEOUT'|'POOL_CONNECT_ERROR' };

/** Close the previous span before switching; durations include network and JS. */
export function markPhase(timing:TransactionTiming|undefined,phase:DiagnosticPhase){
 if(!timing)return;
 const now=performance.now();
 if(timing.phase&&timing.phaseSince!==undefined){timing.phaseMs??={};timing.phaseMs[timing.phase]=(timing.phaseMs[timing.phase]??0)+(now-timing.phaseSince);}
 timing.phase=phase;timing.phaseSince=now;
}
export function finishPhase(timing:TransactionTiming|undefined){
 if(!timing||!timing.phase||timing.phaseSince===undefined)return;
 timing.phaseMs??={};timing.phaseMs[timing.phase]=(timing.phaseMs[timing.phase]??0)+(performance.now()-timing.phaseSince);timing.phaseSince=undefined;
}

async function transaction<T>(pool: Pool, mode: 'exclusive' | 'player', execute: (tx: PoolClient) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  if (timing) timing.started = performance.now();
  let client:PoolClient;
  markPhase(timing,'POOL');
  try { client=await pool.connect(); }
  catch(error) {
    if(timing){
      timing.poolMs=performance.now()-timing.started!;
      const message=error instanceof Error?error.message:'';
      timing.poolFailure=message==='timeout exceeded when trying to connect'?'POOL_QUEUE_TIMEOUT':message==='Connection terminated due to connection timeout'?'POOL_CONNECT_TIMEOUT':'POOL_CONNECT_ERROR';
    }
    throw error;
  }
  if (timing) {
    timing.poolMs = performance.now() - timing.started!;
    const marker=(client as unknown as {[key:symbol]:boolean|undefined})[Symbol.for('jetx.pool.checkout')];
    if(typeof marker==='boolean')timing.poolFresh=marker;
  }
  const holdingSince=performance.now();let released=false;
  try {
    markPhase(timing,'BEGIN');
    // One network round trip, preserving transaction-local timeout settings.
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '10s'");
    // KEY SHARE transactions can overlap each other, but still conflict with
    // the legacy FOR UPDATE used by old deployments and migrations.
    // Never upgrade this lock inside a player transaction (deadlock risk).
    markPhase(timing,'TREASURY_LOCK');
    const rowStart = performance.now();
    const locked = await client.query(mode === 'exclusive'
      ? 'SELECT id FROM demo_treasury WHERE id = 1 FOR UPDATE'
      : 'SELECT id FROM demo_treasury WHERE id = 1 FOR KEY SHARE');
    if (timing) timing.rowMs = performance.now() - rowStart;
    if (locked.rowCount !== 1) throw new TreasuryError('TREASURY_NOT_INITIALIZED');
    if (timing && mode === 'exclusive') timing.acquireMs = performance.now() - timing.started!;
    const result = await execute(client);
    markPhase(timing,'COMMIT');
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { if(timing)timing.rollbackFailed=true; client.release(true); released=true; throw error; }
    throw error;
  } finally { if(timing)timing.holdMs=performance.now()-holdingSince;finishPhase(timing);if(!released)client.release(); }
}


/** Legacy-compatible exclusive transaction; used by config changes and migrations. */
export function withTreasuryTransaction<T>(pool: Pool, execute: (tx: PoolClient) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  return transaction(pool, 'exclusive', execute, timing);
}

/** Identify the player, then serialize all of that player's wallet operations.
 * Cross-player settlement must use non-blocking player locks and row locks.
 * The shared row lock still excludes legacy versions and migrations.
 */
export function withPlayerTreasuryTransaction<T>(pool: Pool, identify: (tx: PoolClient) => Promise<string>, execute: (tx: PoolClient, playerId: string) => Promise<T>, timing?: TransactionTiming): Promise<T> {
  return transaction(pool, 'player', async tx => {
    markPhase(timing,'IDENTIFY');
    const playerId = await identify(tx);
    // A hash collision can only serialize unrelated players, not mix their data.
    markPhase(timing,'PLAYER_LOCK');
    const playerStart = performance.now();
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 80283719))', [playerId]);
    if (timing) timing.playerMs = performance.now() - playerStart;
    if (timing) timing.acquireMs = performance.now() - timing.started!;
    return execute(tx, playerId);
  }, timing);
}
