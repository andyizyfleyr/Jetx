import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { databasePool } from '@/lib/dbPool';
import { failureDetails, failureTiming } from '@/lib/treasury/diagnostics';
import { ensureDemoSchema } from '@/lib/treasury/schema';
import { withPlayerTreasuryTransaction, TreasuryError, type TransactionTiming } from '@/lib/treasury/transactions';
import { skyAction, skySnapshot } from '@/lib/treasury/skyjet';
import { ensureScheduleReady, readScheduleLocked } from '@/lib/modeStore';
import { authenticatedPlayer } from '@/lib/treasury/loadAuth';
const name='chicken_session';function db(){const pool=databasePool();if(!pool)throw new TreasuryError('UNAVAILABLE');return pool;}
function validOrigin(request:NextRequest){try{return new URL(request.headers.get('origin')||request.headers.get('referer')||'').host===(request.headers.get('x-forwarded-host')||request.headers.get('host'));}catch{return false;}}
function fail(e:unknown,timing:TransactionTiming,request:NextRequest,start:number){
 if(e instanceof TreasuryError && e.code==='AUTH_REQUIRED')return NextResponse.json({error:'AUTH_REQUIRED'},{status:401,headers:{'Cache-Control':'no-store'}});
 if(e instanceof TreasuryError && /^(INVALID_|NO_ACTIVE|GAME_IN|INSUFFICIENT)/.test(e.code))return NextResponse.json({error:e.code},{status:409});
 const details=failureDetails(e,timing,'skyjet',request.method==='POST'?'POST':'GET',start,databasePool());
 console.error(JSON.stringify(details.event));
 return NextResponse.json({error:'UNAVAILABLE',...(request.headers.has('x-load-player')?{diagnostic:details.diagnostic,reference:details.reference}:{})},{status:503,headers:{'Cache-Control':'no-store','Server-Timing':failureTiming(timing,start)}});
}
export async function GET(request:NextRequest){const start=performance.now(),timing:TransactionTiming={phase:'REQUEST'};try{
 const token=request.cookies.get(name)?.value;if(!token||!/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');
 timing.phase='SCHEDULE_INIT';await ensureScheduleReady();const database=db();timing.phase='SCHEMA_INIT';await ensureDemoSchema(database);const result=await withPlayerTreasuryTransaction(database,tx=>authenticatedPlayer(tx,request,token),async(tx,player)=>{
  timing.phase='SCHEDULE';const scheduleStart=performance.now();const {now,rounds}=await readScheduleLocked(tx);timing.scheduleMs=performance.now()-scheduleStart;const round=rounds.find(r=>r.start<=now&&now<r.end);if(!round)throw new TreasuryError('INVALID_ROUND');timing.phase='SNAPSHOT';return {...await skySnapshot(tx,player,now,round,timing),serverTime:now,rounds};
 },timing);
 return NextResponse.json({...result,serverTime:Date.now()},{headers:{'Cache-Control':'no-store','Server-Timing':`app;dur=${(performance.now()-start).toFixed(1)}, acquisition;dur=${(timing.acquireMs??0).toFixed(1)}, pool;dur=${(timing.poolMs??0).toFixed(1)}${timing.poolFresh===undefined?'':`, ${timing.poolFresh?'nouvelle':'reutilisee'};dur=${(timing.poolMs??0).toFixed(1)}`}, commun;dur=${(timing.rowMs??0).toFixed(1)}, joueur;dur=${(timing.playerMs??0).toFixed(1)}, calendrier;dur=${(timing.scheduleMs??0).toFixed(1)}`}});
}catch(e){return fail(e,timing,request,start);}}
export async function POST(request:NextRequest){const start=performance.now(),timing:TransactionTiming={phase:'REQUEST'};if(!validOrigin(request))return NextResponse.json({error:'ORIGIN'},{status:403});try{
 const token=request.cookies.get(name)?.value;if(!token||!/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');
 const body=await request.json();if(typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id))throw new TreasuryError('INVALID_ACTION');
 type Action={kind:'place';slot:number;amount:number;autoTarget:number|null;expectedRoundId?:number}|{kind:'cancel'|'cash';slot:number};
 const parse=(input:Record<string,unknown>):Action=>{if(!Number.isInteger(input.slot))throw new TreasuryError('INVALID_ACTION');const slot=input.slot as number;if(input.kind==='place'&&Number.isSafeInteger(input.amount)&&(input.autoTarget===null||typeof input.autoTarget==='number')&&(input.expectedRoundId===undefined||Number.isSafeInteger(input.expectedRoundId)))return {kind:'place',slot,amount:input.amount as number,autoTarget:input.autoTarget as number|null,...(input.expectedRoundId===undefined?{}:{expectedRoundId:input.expectedRoundId as number})};if(input.kind==='cash'||input.kind==='cancel')return {kind:input.kind,slot};throw new TreasuryError('INVALID_ACTION');};
 const actions:Action[]=body.kind==='batch'&&Array.isArray(body.actions)&&body.actions.length>0&&body.actions.length<=2?body.actions.map(parse):[parse(body)];
 timing.phase='SCHEDULE_INIT';await ensureScheduleReady();const database=db();timing.phase='SCHEMA_INIT';await ensureDemoSchema(database);const result=await withPlayerTreasuryTransaction(database,tx=>authenticatedPlayer(tx,request,token),async(tx,player)=>{
  timing.phase='SCHEDULE';const scheduleStart=performance.now();const {now,rounds}=await readScheduleLocked(tx);timing.scheduleMs=performance.now()-scheduleStart;const round=rounds.find(r=>r.start<=now&&now<r.end);if(!round)throw new TreasuryError('INVALID_ROUND');
  timing.phase='ACTION';const next=rounds.find(r=>r.id===round.id+1);
  if(body.kind!=='batch')return skyAction(tx,player,body.id,actions[0],round,now,next,timing);
  timing.phase='ACTION_PRIOR';const prior=await tx.query<{response:unknown;matches:boolean}>('SELECT response,request=$3::jsonb AS matches FROM demo_skyjet_actions WHERE player_id=$1 AND action_id=$2',[player,body.id,JSON.stringify(actions)]);
  if(prior.rows[0]){if(!prior.rows[0].matches)throw new TreasuryError('IDEMPOTENCY_CONFLICT');return prior.rows[0].response;}
  let result:unknown;for(let i=0;i<actions.length;i++){const h=createHash('sha256').update(`${body.id}:${i}`).digest('hex');const child=`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;result=await skyAction(tx,player,child,actions[i],round,now,next,timing);}
  timing.phase='ACTION_SAVE';await tx.query('INSERT INTO demo_skyjet_actions(player_id,action_id,request,response) VALUES($1,$2,$3::jsonb,$4::jsonb)',[player,body.id,JSON.stringify(actions),JSON.stringify(result)]);return result;
 },timing);
 return NextResponse.json(result,{headers:{'Cache-Control':'no-store','Server-Timing':`app;dur=${(performance.now()-start).toFixed(1)}, acquisition;dur=${(timing.acquireMs??0).toFixed(1)}, pool;dur=${(timing.poolMs??0).toFixed(1)}${timing.poolFresh===undefined?'':`, ${timing.poolFresh?'nouvelle':'reutilisee'};dur=${(timing.poolMs??0).toFixed(1)}`}, commun;dur=${(timing.rowMs??0).toFixed(1)}, joueur;dur=${(timing.playerMs??0).toFixed(1)}, calendrier;dur=${(timing.scheduleMs??0).toFixed(1)}`}});
}catch(e){return fail(e,timing,request,start);}}
