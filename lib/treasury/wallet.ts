import 'server-only';
import type { PoolClient } from 'pg';
import { TreasuryError } from './transactions';

type GameName = 'skyjet' | 'pilot-chicken';
type Wager = { player_id: string; game: GameName; stake: string; funded_stake: string; status: string; payout: string | null };

// All functions require a treasury transaction: either the exclusive lock, or
// the player-scoped lock from withPlayerTreasuryTransaction. They are internal: server game engines must validate
// player identity, stake limits, free-bet entitlement and every outcome.
export async function createDemoWallet(tx: PoolClient, playerId: string, game: GameName, operationId: string, initialBalance:bigint=BigInt(3000000)) {
  // Initialize legacy and shared rows in one round trip. The event is emitted
  // only for the transaction that actually created the shared wallet.
  const result=await tx.query<{created:boolean}>(`WITH legacy AS (
    INSERT INTO demo_wallets(player_id,game,balance) VALUES($1,$2,0)
    ON CONFLICT(player_id,game) DO NOTHING RETURNING player_id
  ), shared AS (
    INSERT INTO demo_shared_wallets(player_id,balance) VALUES($1,$4::bigint)
    ON CONFLICT(player_id) DO NOTHING RETURNING balance
  ), event AS (
    INSERT INTO demo_wallet_events(operation_id,player_id,game,kind,amount,balance_after)
    SELECT $3,$1,$2,'initial',$4::bigint,balance FROM shared CROSS JOIN (SELECT count(*) FROM legacy) AS initialized
    RETURNING operation_id
  ) SELECT EXISTS(SELECT 1 FROM shared) AS created, (SELECT count(*) FROM event) AS events`,[playerId,game,operationId,initialBalance.toString()]);
  return result.rows[0].created;
}

export async function openWager(tx: PoolClient, args: { playerId: string; game: GameName; betId: string; operationId: string; stake: bigint; fundedStake: bigint }) {
  if (args.stake <= BigInt(0) || args.fundedStake < BigInt(0) || args.fundedStake > args.stake) throw new TreasuryError('INVALID_STAKE');
  const prior = await tx.query<Wager>('SELECT player_id, game, stake, funded_stake, status, payout FROM demo_wagers WHERE bet_id = $1', [args.betId]);
  if (prior.rows[0]) {
    const b = prior.rows[0];
    if (b.player_id !== args.playerId || b.game !== args.game || BigInt(b.stake) !== args.stake || BigInt(b.funded_stake) !== args.fundedStake) throw new TreasuryError('IDEMPOTENCY_CONFLICT');
    const ev = await tx.query('SELECT 1 FROM demo_wallet_events WHERE operation_id = $1 AND bet_id = $2 AND kind = $3', [args.operationId, args.betId, 'stake']);
    if (!ev.rows.length) throw new TreasuryError('BET_ALREADY_EXISTS');
    return { applied: false };
  }
  const balance = await tx.query<{ balance: string }>('UPDATE demo_shared_wallets SET balance = balance - $2::bigint WHERE player_id=$1 AND balance >= $2::bigint RETURNING balance', [args.playerId, args.fundedStake.toString()]);
  if (!balance.rows[0]) throw new TreasuryError('INSUFFICIENT_BALANCE');
  await tx.query(`WITH wager AS (
    INSERT INTO demo_wagers(bet_id,player_id,game,stake,funded_stake,status) VALUES ($1,$2,$3,$4,$5,'open') RETURNING bet_id
  ) INSERT INTO demo_wallet_events(operation_id,player_id,game,bet_id,kind,amount,balance_after)
    SELECT $6,$2,$3,bet_id,'stake',$7,$8 FROM wager`,[args.betId,args.playerId,args.game,args.stake.toString(),args.fundedStake.toString(),args.operationId,(-args.fundedStake).toString(),balance.rows[0].balance]);
  return { applied: true };
}

export async function finishWager(tx: PoolClient, args: { playerId: string; betId: string; operationId: string; payout: bigint; cancel?: boolean }) {
  if (args.payout < BigInt(0)) throw new TreasuryError('INVALID_PAYOUT');
  const result = await tx.query<Wager>('SELECT player_id,game,stake,funded_stake,status,payout FROM demo_wagers WHERE bet_id=$1 FOR UPDATE', [args.betId]);
  const bet = result.rows[0];
  if (!bet || bet.player_id !== args.playerId) throw new TreasuryError('INVALID_BET');
  const prior = await tx.query<{ amount: string; kind: string; bet_id: string }>('SELECT amount,kind,bet_id FROM demo_wallet_events WHERE operation_id=$1', [args.operationId]);
  if (prior.rows[0]) {
    const e = prior.rows[0];
    if (e.bet_id !== args.betId || e.kind !== (args.cancel ? 'refund' : 'payout') || BigInt(e.amount) !== args.payout) throw new TreasuryError('IDEMPOTENCY_CONFLICT');
    return { applied: false };
  }
  const funded = BigInt(bet.funded_stake);
  if (bet.status !== 'open' || (args.cancel && args.payout !== funded)) throw new TreasuryError('INVALID_SETTLEMENT');
  // Settlement and its ledger entry remain atomic, with fewer database trips.
  const settled=await tx.query(`WITH reservation AS (
    UPDATE demo_risk_reservations SET status=$2,risk=0,updated_at=now() WHERE bet_id=$1 AND status='open' RETURNING bet_id
  ), balance AS (
    UPDATE demo_shared_wallets SET balance=balance+$3::bigint WHERE player_id=$4 RETURNING balance
  ), wager AS (
    UPDATE demo_wagers SET status=$2,payout=$3 WHERE bet_id=$1 RETURNING bet_id
  ) INSERT INTO demo_wallet_events(operation_id,player_id,game,bet_id,kind,amount,balance_after)
    SELECT $5,$4,$6,w.bet_id,$7,$3,b.balance FROM wager w CROSS JOIN balance b
    RETURNING operation_id`,[args.betId,args.cancel?'cancelled':'settled',args.payout.toString(),args.playerId,args.operationId,bet.game,args.cancel?'refund':'payout']);
  if(settled.rowCount!==1)throw new TreasuryError('INVALID_SETTLEMENT');
  return { applied: true };
}
