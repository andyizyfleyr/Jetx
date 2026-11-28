import {randomBytes,randomUUID} from 'node:crypto';
import {NextResponse,type NextRequest} from 'next/server';
import {Pool} from 'pg';
import {ensureDemoSchema} from '@/lib/treasury/schema';
import {withTreasuryTransaction,TreasuryError} from '@/lib/treasury/transactions';
import {ownerId,sessionToken,sameOrigin,digestToken} from '@/lib/treasury/loadAuth';
let pool:Pool|undefined;
function db(){if(!process.env.DATABASE_URL)throw new TreasuryError('UNAVAILABLE');return pool??=new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});}
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
function fail(e:unknown){if(e instanceof TreasuryError){if(e.code==='AUTH_REQUIRED')return json({error:e.code},401);if(e.code==='ACTIVE_RUN'||e.code==='INVALID_RUN')return json({error:e.code},409);if(e.code==='INVALID_ACTION')return json({error:e.code},400);}console.error('Load test unavailable',e instanceof Error?e.message:'unknown');return json({error:'UNAVAILABLE'},503);}
export async function GET(request:NextRequest){try{const token=sessionToken(request),database=db();await ensureDemoSchema(database);const result=await withTreasuryTransaction(database,async tx=>{await ownerId(tx,token);return {allowed:true};});return json(result);}catch(e){return fail(e);}}
export async function POST(request:NextRequest){
 if(!sameOrigin(request))return json({error:'ORIGIN'},403);
 try{
  const token=sessionToken(request),body=await request.json();
  if(!body||!['start','add','stop','reset'].includes(body.kind))throw new TreasuryError('INVALID_ACTION');
  if(body.kind!=='start'&&body.kind!=='reset'&&(typeof body.runId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.runId)))throw new TreasuryError('INVALID_ACTION');
  if(body.kind==='add'&&(!Number.isInteger(body.count)||body.count<1||body.count>25))throw new TreasuryError('INVALID_ACTION');
  const database=db();await ensureDemoSchema(database);
  const result=await withTreasuryTransaction(database,async tx=>{
   const owner=await ownerId(tx,token);
   if(body.kind==='reset'){
    await tx.query("UPDATE demo_load_runs SET state='stopped' WHERE owner_id=$1 AND state='active'",[owner]);
    await tx.query("DELETE FROM demo_load_players WHERE run_id IN (SELECT id FROM demo_load_runs WHERE owner_id=$1 AND state='stopped')",[owner]);
    return {stopped:true};
   }
   if(body.kind==='start'){
    await tx.query("UPDATE demo_load_runs SET state='stopped' WHERE owner_id=$1 AND state='active' AND expires_at<=now()",[owner]);
    await tx.query("DELETE FROM demo_load_players WHERE run_id IN (SELECT id FROM demo_load_runs WHERE owner_id=$1 AND state='stopped')",[owner]);
    const active=await tx.query("SELECT 1 FROM demo_load_runs WHERE owner_id=$1 AND state='active' AND expires_at>now()",[owner]);if(active.rowCount)throw new TreasuryError('ACTIVE_RUN');
    const id=randomUUID();await tx.query("INSERT INTO demo_load_runs(id,owner_id,state,expires_at) VALUES($1,$2,'active',now()+interval '30 minutes')",[id,owner]);return {runId:id};
   }
   if(body.kind==='stop'){
    const closed=await tx.query("UPDATE demo_load_runs SET state='stopped' WHERE id=$1 AND owner_id=$2 AND state='active' RETURNING id",[body.runId,owner]);
    if(closed.rowCount)await tx.query('DELETE FROM demo_load_players WHERE run_id=$1',[body.runId]);
    return {stopped:true};
   }
   const run=await tx.query("UPDATE demo_load_runs SET player_count=player_count+$3 WHERE id=$1 AND owner_id=$2 AND state='active' AND expires_at>now() AND player_count+$3<=1000 RETURNING id",[body.runId,owner,body.count]);
   if(!run.rowCount)throw new TreasuryError('INVALID_RUN');
   const players=Array.from({length:body.count},()=>({player:randomUUID(),token:randomBytes(32).toString('hex')}));
   await tx.query(`INSERT INTO demo_load_players(run_id,player_id,token_hash) SELECT $1,(x->>'player')::uuid,x->>'hash' FROM jsonb_array_elements($2::jsonb) x`,[body.runId,JSON.stringify(players.map(p=>({player:p.player,hash:digestToken(p.token)})))]);
   return {tokens:players.map(p=>p.token)};
  });return json(result);
 }catch(e){return fail(e);}
}
