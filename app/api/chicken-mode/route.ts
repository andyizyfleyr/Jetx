import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { Pool } from 'pg';
import { ensureDemoSchema } from '@/lib/treasury/schema';
import { withTreasuryTransaction, TreasuryError } from '@/lib/treasury/transactions';
import { difficulties, type Difficulty } from '@/lib/pilot-chicken/format';

let pool:Pool|undefined;
function database(){if(!process.env.DATABASE_URL)throw new TreasuryError('UNAVAILABLE');return pool??=new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});}
function originOK(request:NextRequest){try{return new URL(request.headers.get('origin')||request.headers.get('referer')||'').host===(request.headers.get('x-forwarded-host')||request.headers.get('host'));}catch{return false;}}
function failure(e:unknown){if(e instanceof TreasuryError && e.code==='AUTH_REQUIRED')return NextResponse.json({error:'AUTH_REQUIRED'},{status:401});if(e instanceof TreasuryError && e.code==='INVALID_MODE')return NextResponse.json({error:'INVALID_MODE'},{status:400});return NextResponse.json({error:'UNAVAILABLE'},{status:503});}
async function access(request:NextRequest, difficulty?:Difficulty){
 const token=request.cookies.get('chicken_session')?.value;
 if(!token || !/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');
 const db=database();await ensureDemoSchema(db);
 const tokenHash=createHash('sha256').update(token).digest('hex');
 // A read-only mode request never modifies the wallet. Read account and mode
 // in one statement, without blocking bets behind the global wallet lock.
 if(!difficulty){
  const result=await db.query<{difficulty:Difficulty|null}>(`SELECT c.difficulty FROM demo_sessions s
   JOIN demo_accounts a ON a.player_id=s.player_id
   LEFT JOIN demo_chicken_config c ON c.id=1 WHERE s.token_hash=$1`,[tokenHash]);
  if(!result.rows.length)throw new TreasuryError('AUTH_REQUIRED');
  if(!result.rows[0].difficulty)throw new TreasuryError('UNAVAILABLE');
  return {difficulty:result.rows[0].difficulty,oddsDifficulty:'Easy'};
 }
 // Writes still take the same lock as starting a game: the winning order of
 // the two transactions determines which difficulty a new game receives.
 return withTreasuryTransaction(db,async tx=>{
  const account=await tx.query('SELECT 1 FROM demo_sessions s JOIN demo_accounts a ON a.player_id=s.player_id WHERE s.token_hash=$1',[tokenHash]);
  if(!account.rows.length)throw new TreasuryError('AUTH_REQUIRED');
  const result=await tx.query<{difficulty:Difficulty}>('UPDATE demo_chicken_config SET difficulty=$1,updated_at=now() WHERE id=1 RETURNING difficulty',[difficulty]);
  if(!result.rows[0])throw new TreasuryError('UNAVAILABLE');
  return {difficulty:result.rows[0].difficulty,oddsDifficulty:'Easy'};
 });
}
export async function GET(request:NextRequest){try{return NextResponse.json(await access(request),{headers:{'Cache-Control':'no-store'}});}catch(e){return failure(e);}}
export async function POST(request:NextRequest){
 if(!originOK(request))return NextResponse.json({error:'ORIGIN'},{status:403});
 try{const body=await request.json();if(!difficulties.includes(body?.difficulty))throw new TreasuryError('INVALID_MODE');return NextResponse.json(await access(request,body.difficulty),{headers:{'Cache-Control':'no-store'}});}catch(e){return failure(e);}
}
