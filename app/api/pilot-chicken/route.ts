import { NextResponse, type NextRequest } from 'next/server';
import { databasePool } from '@/lib/dbPool';
import { ensureDemoSchema } from '@/lib/treasury/schema';
import { withPlayerTreasuryTransaction, TreasuryError, type TransactionTiming } from '@/lib/treasury/transactions';
import { chickenAction, chickenSnapshot } from '@/lib/treasury/chicken';
import { difficulties, type Difficulty } from '@/lib/pilot-chicken/format';
import { authenticatedPlayer } from '@/lib/treasury/loadAuth';

const name='chicken_session';
function db(){const pool=databasePool();if(!pool)throw new TreasuryError('UNAVAILABLE');return pool;}
function validOrigin(request:NextRequest){try{const source=request.headers.get('origin')||request.headers.get('referer')||'';return new URL(source).host===(request.headers.get('x-forwarded-host')||request.headers.get('host'));}catch{return false;}}
function fail(e:unknown,timing:TransactionTiming,request:NextRequest){if(e instanceof TreasuryError && e.code==='AUTH_REQUIRED')return NextResponse.json({error:'AUTH_REQUIRED'},{status:401,headers:{'Cache-Control':'no-store'}});if(e instanceof TreasuryError && /^(INVALID_|NO_ACTIVE|GAME_IN|FREE_USED|INSUFFICIENT)/.test(e.code)) return NextResponse.json({error:e.code},{status:409});console.error('Pilot Chicken server unavailable', e instanceof Error ? e.message : 'unknown');return NextResponse.json({error:'UNAVAILABLE',...(request.headers.has('x-load-player')&&timing.poolFailure?{diagnostic:timing.poolFailure}:{})},{status:503});}
export async function GET(request:NextRequest){const start=performance.now(),timing:TransactionTiming={};try{
 const token=request.cookies.get(name)?.value;if(!token||!/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');
 const database=db();await ensureDemoSchema(database);const result=await withPlayerTreasuryTransaction(database,tx=>authenticatedPlayer(tx,request,token),(tx,player)=>chickenSnapshot(tx,player),timing);
 return NextResponse.json(result,{headers:{'Cache-Control':'no-store','Server-Timing':`app;dur=${(performance.now()-start).toFixed(1)}, acquisition;dur=${(timing.acquireMs??0).toFixed(1)}, pool;dur=${(timing.poolMs??0).toFixed(1)}${timing.poolFresh===undefined?'':`, ${timing.poolFresh?'nouvelle':'reutilisee'};dur=${(timing.poolMs??0).toFixed(1)}`}, commun;dur=${(timing.rowMs??0).toFixed(1)}, joueur;dur=${(timing.playerMs??0).toFixed(1)}`}});
}catch(e){return fail(e,timing,request);}}
export async function POST(request:NextRequest){
 const start=performance.now(),timing:TransactionTiming={};
 if(!validOrigin(request))return NextResponse.json({error:'ORIGIN'},{status:403});
 try{
  const token=request.cookies.get(name)?.value;if(!token||!/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');
  const body=await request.json();const id=body?.id;
  if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))throw new TreasuryError('INVALID_ACTION');
  let action:{kind:'start';amount:number;difficulty:Difficulty;free:boolean}|{kind:'next'|'cash'};
  if(body.kind==='start'&&Number.isSafeInteger(body.amount)&&difficulties.includes(body.difficulty)&&typeof body.free==='boolean') action={kind:'start',amount:body.amount,difficulty:body.difficulty,free:body.free};
  else if(body.kind==='next'||body.kind==='cash')action={kind:body.kind};else throw new TreasuryError('INVALID_ACTION');
  const database=db();await ensureDemoSchema(database);const result=await withPlayerTreasuryTransaction(database,tx=>authenticatedPlayer(tx,request,token),(tx,player)=>chickenAction(tx,player,id,action),timing);
  return NextResponse.json(result,{headers:{'Cache-Control':'no-store','Server-Timing':`app;dur=${(performance.now()-start).toFixed(1)}, acquisition;dur=${(timing.acquireMs??0).toFixed(1)}, pool;dur=${(timing.poolMs??0).toFixed(1)}${timing.poolFresh===undefined?'':`, ${timing.poolFresh?'nouvelle':'reutilisee'};dur=${(timing.poolMs??0).toFixed(1)}`}, commun;dur=${(timing.rowMs??0).toFixed(1)}, joueur;dur=${(timing.playerMs??0).toFixed(1)}`}});
 }catch(e){return fail(e,timing,request);}
}
