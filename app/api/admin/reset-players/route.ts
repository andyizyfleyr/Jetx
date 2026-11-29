import {NextResponse,type NextRequest} from 'next/server';
import {databasePool} from '@/lib/dbPool';
import {ensureDemoSchema} from '@/lib/treasury/schema';
import {withTreasuryTransaction,TreasuryError} from '@/lib/treasury/transactions';
import {ownerId,sessionToken,sameOrigin} from '@/lib/treasury/loadAuth';

// Deliberately no CASCADE: an unknown foreign key must abort the entire reset.
const RESET_TABLES=['demo_chicken_round_players','demo_chicken_rounds','demo_skyjet_bets','demo_skyjet_actions','demo_chicken_actions','demo_chicken_state','demo_wallet_events','demo_wagers','demo_wallets','demo_treasury_events','demo_risk_reservations','demo_load_players','demo_load_runs'] as const;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest){
 if(!sameOrigin(request))return json({error:'ORIGIN'},403);
 try{
  const token=sessionToken(request),body=await request.json();
  if(!body||body.confirmation!=='SUPPRIMER' || body.backup!==true)return json({error:'CONFIRMATION'},400);
  const pool=databasePool();if(!pool)throw new Error('UNAVAILABLE');await ensureDemoSchema(pool);
  const result=await withTreasuryTransaction(pool,async tx=>{
   // Exclude logins and account changes throughout the reset; existing game
   // transactions are excluded by the treasury lock held by this transaction.
   await tx.query('LOCK TABLE demo_login_limits, demo_accounts, demo_sessions IN ACCESS EXCLUSIVE MODE');
   const owner=await ownerId(tx,token);
   const wallet=await tx.query<{balance:string}>('SELECT balance::text AS balance FROM demo_shared_wallets WHERE player_id=$1 FOR UPDATE',[owner]);
   if(wallet.rowCount!==1)throw new TreasuryError('OWNER_WALLET_MISSING');
   const legacy=await tx.query<{game:string;balance:string}>('SELECT game,balance::text FROM demo_wallets WHERE player_id=$1',[owner]);
   const count=await tx.query<{accounts:string}>('SELECT count(*)::text AS accounts FROM demo_accounts WHERE player_id<>$1',[owner]);
   await tx.query(`TRUNCATE TABLE ${RESET_TABLES.map(t=>'"'+t+'"').join(', ')}`);
   for(const row of legacy.rows)await tx.query('INSERT INTO demo_wallets(player_id,game,balance) VALUES($1,$2,$3)',[owner,row.game,row.balance]);
   await tx.query('DELETE FROM demo_shared_wallets WHERE player_id<>$1',[owner]);
   await tx.query('DELETE FROM demo_sessions WHERE player_id<>$1',[owner]);
   await tx.query('DELETE FROM demo_accounts WHERE player_id<>$1',[owner]);
   await tx.query('DELETE FROM demo_login_limits');
   const verified=await tx.query<{balance:string;username:string}>(`SELECT w.balance::text,a.username FROM demo_shared_wallets w JOIN demo_accounts a ON a.player_id=w.player_id WHERE w.player_id=$1`,[owner]);
   if(verified.rowCount!==1||verified.rows[0].username!=='andyizyfleur'||verified.rows[0].balance!==wallet.rows[0].balance)throw new Error('PRESERVATION_CHECK_FAILED');
   return {ok:true,removedAccounts:Number(count.rows[0].accounts)};
  });
  return json(result);
 }catch(error){
  if(error instanceof TreasuryError&&error.code==='AUTH_REQUIRED')return json({error:'AUTH_REQUIRED'},401);
  if(error instanceof TreasuryError&&error.code==='OWNER_WALLET_MISSING')return json({error:'OWNER_WALLET_MISSING'},409);
  // Do not log database messages or credentials.
  console.error(JSON.stringify({event:'reset_players_failed'}));return json({error:'RESET_FAILED'},503);
 }
}
