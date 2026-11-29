import 'server-only';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { SharedRound } from '../sharedRounds';
import { createDemoWallet, openWager, finishWager } from './wallet';
import { TreasuryError, type TransactionTiming } from './transactions';

type Bet = {bet_id:string;player_id:string;slot:number;round_id:string;flight_start:number;crash_at:number;crash:number;cap_payout:string;auto_target:number|null;stake:string;status:string};
type Action = {kind:'place';slot:number;amount:number;autoTarget:number|null;expectedRoundId?:number} | {kind:'cancel'|'cash';slot:number};
async function openBets(tx:PoolClient,playerId?:string){return (await tx.query<Bet>(`SELECT b.*,w.stake FROM demo_skyjet_bets b JOIN demo_wagers w ON w.bet_id=b.bet_id WHERE b.status='open' ${playerId?'AND b.player_id=$1':''} ORDER BY b.created_at`,playerId?[playerId]:[])).rows;}
// Current player is locked by the transaction wrapper. Claim their due bets
// first, so an automatic payout always takes precedence over a manual action.
// Other disconnected players are settled opportunistically, in small batches.
async function settleDue(tx:PoolClient,now:number,playerId:string,timing?:TransactionTiming){
 if(timing)timing.phase='SETTLEMENT_CLAIM';
 const query=`SELECT b.*,w.stake FROM demo_skyjet_bets b
  JOIN demo_wagers w ON w.bet_id=b.bet_id
  WHERE b.status='open' AND (
   b.crash_at <= $1 OR
   (b.auto_target > 0 AND b.flight_start + ln(b.auto_target) / .00006 <= $1 + 5) OR
   (b.cap_payout > 0 AND b.flight_start + ln(b.cap_payout::double precision / w.stake::double precision) / .00006 <= $1 + 5)
  )`;
 // Never skip the current player's bets: their automatic settlement must be
 // applied before a cash-out, cancellation, balance read or next wager.
 // One database round trip; the dependency forces the player's own row locks
 // to be acquired before opportunistically claiming unrelated rows.
 const claimed=await tx.query<Bet & {is_own:boolean}>(`WITH own AS MATERIALIZED (
  ${query} AND b.player_id=$2 ORDER BY b.created_at FOR UPDATE OF b
 ), others AS MATERIALIZED (
  ${query} AND b.player_id<>$2 AND (SELECT count(*) FROM own)>=0
  ORDER BY b.created_at LIMIT 32 FOR UPDATE OF b SKIP LOCKED
 ) SELECT own.*,true AS is_own FROM own UNION ALL SELECT others.*,false AS is_own FROM others`,[now,playerId]);
 const own=claimed.rows.filter(b=>b.is_own),others=claimed.rows.filter(b=>!b.is_own);
 // Never wait for another player's wallet: holding two player locks in opposite
 // order would deadlock. Row locks and try-locks prevent duplicate settlement.
 let available:Bet[]=[];
 if(others.length){
  if(timing)timing.phase='SETTLEMENT_LOCK';
  const ids=[...new Set(others.map(b=>b.player_id))].sort();
  const locks=await tx.query<{player_id:string;locked:boolean}>(`SELECT player_id,pg_try_advisory_xact_lock(hashtextextended(player_id::text,80283719)) AS locked FROM unnest($1::uuid[]) AS player_id`,[ids]);
  const acquired=new Set(locks.rows.filter(row=>row.locked).map(row=>row.player_id));
  available=others.filter(b=>acquired.has(b.player_id));
 }
 const due={rows:[...own,...available]};
 const settlements:{betId:string;playerId:string;operationId:string;payout:string}[]=[];
 for(const b of due.rows){
  const stake=Number(b.stake),cap=Number(b.cap_payout),capMultiplier=cap>0?cap/stake:Infinity;
  // Preserve the original terms of wagers accepted by older deployments.
  const target=b.auto_target===null?capMultiplier:Math.min(b.auto_target,capMultiplier);
  const targetTime=b.flight_start+Math.log(target)/.00006;
  let payout:number|undefined;
  if(targetTime < b.crash_at && now>=targetTime) payout=Math.min(cap>0?cap:Infinity,Math.floor(stake*target));
  else if(now>=b.crash_at) payout=0;
  if(payout!==undefined)settlements.push({betId:b.bet_id,playerId:b.player_id,operationId:randomUUID(),payout:BigInt(payout).toString()});
 }
 if(!settlements.length)return;
 // One set-based operation replaces many database round trips while retaining
 // player and bet locks with one ledger entry per bet. The running balance is
 // computed in deterministic input order when a player has multiple payouts.
 if(timing)timing.phase='SETTLEMENT_APPLY';
 const result=await tx.query<{wagers:string;wallets:string;bets:string;events:string}>(`
  WITH items AS MATERIALIZED (
   SELECT x.ord, (x.item->>'betId')::uuid bet_id,(x.item->>'playerId')::uuid player_id,
    (x.item->>'operationId')::uuid operation_id,(x.item->>'payout')::bigint payout
   FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS x(item,ord)
  ), eligible AS MATERIALIZED (
   SELECT i.* FROM items i JOIN demo_wagers w ON w.bet_id=i.bet_id AND w.player_id=i.player_id AND w.status='open'
   JOIN demo_shared_wallets sw ON sw.player_id=i.player_id
  ), wagers AS (
   UPDATE demo_wagers w SET status='settled',payout=i.payout FROM eligible i WHERE w.bet_id=i.bet_id RETURNING w.bet_id
  ), reservations AS (
   UPDATE demo_risk_reservations r SET status='settled',risk=0,updated_at=now()
   FROM eligible i WHERE r.bet_id=i.bet_id AND r.status='open' RETURNING r.bet_id
  ), sums AS (SELECT player_id,sum(payout)::bigint amount FROM eligible GROUP BY player_id),
  wallets AS (
   UPDATE demo_shared_wallets w SET balance=w.balance+s.amount FROM sums s WHERE w.player_id=s.player_id RETURNING w.player_id,w.balance
  ), bets AS (
   UPDATE demo_skyjet_bets b SET status='settled' FROM eligible i WHERE b.bet_id=i.bet_id AND b.status='open' RETURNING b.bet_id
  ), ledger AS (
   INSERT INTO demo_wallet_events(operation_id,player_id,game,bet_id,kind,amount,balance_after)
   SELECT i.operation_id,i.player_id,'skyjet',i.bet_id,'payout',i.payout,
    w.balance-COALESCE(sum(i.payout) OVER (PARTITION BY i.player_id ORDER BY i.ord ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING),0)
   FROM eligible i JOIN wallets w ON w.player_id=i.player_id JOIN wagers v ON v.bet_id=i.bet_id JOIN bets b ON b.bet_id=i.bet_id
   RETURNING bet_id
  ) SELECT (SELECT count(*) FROM wagers)::text wagers,(SELECT count(*) FROM wallets)::text wallets,
    (SELECT count(*) FROM bets)::text bets,(SELECT count(*) FROM ledger)::text events`,[JSON.stringify(settlements)]);
 const counts=result.rows[0],players=new Set(settlements.map(s=>s.playerId)).size;
 if(Number(counts.wagers)!==settlements.length || Number(counts.bets)!==settlements.length || Number(counts.events)!==settlements.length || Number(counts.wallets)!==players)throw new TreasuryError('INVALID_SETTLEMENT');
}
async function snapshot(tx:PoolClient,playerId:string,now:number,round?:SharedRound,timing?:TransactionTiming){
 if(timing)timing.phase='SNAPSHOT_READ';
 // All four independent reads use one snapshot and one database round trip.
 const result=await tx.query<{balance:string;bets:Bet[];used:{slot:number}[];settled:{slot:number;payout:string;stake:string}[]}>(`SELECT sw.balance::text AS balance,
  COALESCE((SELECT json_agg(json_build_object('slot',b.slot,'stake',w.stake::text,'round_id',b.round_id::text,'flight_start',b.flight_start,'cap_payout',b.cap_payout::text) ORDER BY b.created_at)
    FROM demo_skyjet_bets b JOIN demo_wagers w ON w.bet_id=b.bet_id WHERE b.player_id=$1 AND b.status='open'),'[]'::json) AS bets,
  COALESCE((SELECT json_agg(row_to_json(u)) FROM (SELECT DISTINCT slot FROM demo_skyjet_bets WHERE player_id=$1 AND round_id=$2 AND status<>'cancelled' AND $3::boolean) u),'[]'::json) AS used,
  COALESCE((SELECT json_agg(row_to_json(s)) FROM (SELECT DISTINCT ON (b.slot) b.slot,w.payout::text AS payout,w.stake::text AS stake FROM demo_skyjet_bets b JOIN demo_wagers w ON w.bet_id=b.bet_id WHERE b.player_id=$1 AND b.round_id=$2 AND b.status='settled' AND w.payout IS NOT NULL ORDER BY b.slot,b.created_at DESC) s),'[]'::json) AS settled
  FROM demo_shared_wallets sw WHERE sw.player_id=$1`,[playerId,round?.id??null,!!round&&now>=round.flightStart&&now<round.crashAt]);
 const row=result.rows[0];
 const bets=row.bets.map(b=>({slot:b.slot,amount:Number(b.stake)/100,roundId:Number(b.round_id),status:now<b.flight_start?'queued':'active',capPayout:Number(b.cap_payout)>0?Number(b.cap_payout)/100:null}));
 const results=row.settled.map(r=>({slot:r.slot,roundId:round!.id,type:Number(r.payout)>0?'won':'lost',amount:Number(Number(r.payout)>0?r.payout:r.stake)/100}));
 return {balance:Number(row.balance)/100,bets,usedRoundId:round?.id??null,usedSlots:row.used.map(r=>r.slot),results};
}
export async function skySnapshot(tx:PoolClient,playerId:string,now:number,round?:SharedRound,timing?:TransactionTiming){if(timing)timing.phase='WALLET_INIT';await createDemoWallet(tx,playerId,'skyjet',randomUUID());await settleDue(tx,now,playerId,timing);return snapshot(tx,playerId,now,round,timing);}
export async function skyAction(tx:PoolClient,playerId:string,actionId:string,action:Action,round:SharedRound,now:number,next?:SharedRound,timing?:TransactionTiming){
 if(timing)timing.phase='ACTION_PRIOR';
 const prior=await tx.query<{request:Action;response:unknown}>('SELECT request,response FROM demo_skyjet_actions WHERE player_id=$1 AND action_id=$2',[playerId,actionId]);
 if(prior.rows[0]){const a=prior.rows[0].request;if(a.kind!==action.kind||a.slot!==action.slot||(a.kind==='place'&&action.kind==='place'&&(a.amount!==action.amount||a.autoTarget!==action.autoTarget||a.expectedRoundId!==action.expectedRoundId)))throw new TreasuryError('IDEMPOTENCY_CONFLICT');return prior.rows[0].response;}
 if(timing)timing.phase='WALLET_INIT';await createDemoWallet(tx,playerId,'skyjet',randomUUID());await settleDue(tx,now,playerId,timing);
 if(timing)timing.phase='ACTION';
 if(!Number.isInteger(action.slot)||action.slot<0||action.slot>1)throw new TreasuryError('INVALID_SLOT');
 const bet=(await openBets(tx,playerId)).find(b=>b.slot===action.slot);
 if(action.kind==='place'){
  if(bet)throw new TreasuryError('GAME_IN_PROGRESS');
  if(now<round.start||now>=round.end)throw new TreasuryError('INVALID_ROUND');
  const targetRound=now<round.flightStart ? round : next;
  if(!targetRound || targetRound.id!==round.id+1 && targetRound.id!==round.id || action.expectedRoundId!==undefined && targetRound.id!==action.expectedRoundId)throw new TreasuryError('INVALID_ROUND');
  if(now>=round.flightStart && now<round.crashAt){
   const used=await tx.query("SELECT 1 FROM demo_skyjet_bets WHERE player_id=$1 AND slot=$2 AND round_id=$3 AND status<>'cancelled' LIMIT 1",[playerId,action.slot,round.id]);
   if(used.rowCount)throw new TreasuryError('GAME_IN_PROGRESS');
  }
  if(!Number.isSafeInteger(action.amount)||action.amount<20000||action.amount>1000000 || (action.autoTarget!==null&&(!Number.isFinite(action.autoTarget)||action.autoTarget<1.01||action.autoTarget>10000)))throw new TreasuryError('INVALID_BET');
  const stake=BigInt(action.amount),betId=randomUUID();
  await openWager(tx,{playerId,game:'skyjet',betId,operationId:actionId,stake,fundedStake:stake});
  await tx.query("INSERT INTO demo_skyjet_bets(bet_id,player_id,slot,round_id,flight_start,crash_at,crash,cap_payout,auto_target,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'open')",[betId,playerId,action.slot,targetRound.id,targetRound.flightStart,targetRound.crashAt,targetRound.crash,'0',action.autoTarget]);
 }else{
  if(!bet)throw new TreasuryError('NO_ACTIVE_GAME');
  if(action.kind==='cancel'){
   if(now>=bet.flight_start)throw new TreasuryError('INVALID_ROUND');
   await finishWager(tx,{playerId,betId:bet.bet_id,operationId:actionId,payout:BigInt(bet.stake),cancel:true});
   await tx.query("UPDATE demo_skyjet_bets SET status='cancelled' WHERE bet_id=$1",[bet.bet_id]);
  }else if(action.kind==='cash'){
   if(now<bet.flight_start||now>=bet.crash_at)throw new TreasuryError('INVALID_ROUND');
   const payout=Math.min(Number(bet.cap_payout)>0?Number(bet.cap_payout):Infinity,Math.floor(Number(bet.stake)*Math.exp(.00006*(now-bet.flight_start))));
   await finishWager(tx,{playerId,betId:bet.bet_id,operationId:actionId,payout:BigInt(payout)});
   await tx.query("UPDATE demo_skyjet_bets SET status='settled' WHERE bet_id=$1",[bet.bet_id]);
  }else throw new TreasuryError('INVALID_ACTION');
 }
 const response=await snapshot(tx,playerId,now,round,timing);
 if(timing)timing.phase='ACTION_SAVE';
 await tx.query('INSERT INTO demo_skyjet_actions(player_id,action_id,request,response) VALUES($1,$2,$3::jsonb,$4::jsonb)',[playerId,actionId,JSON.stringify(action),JSON.stringify(response)]);
 return response;
}
