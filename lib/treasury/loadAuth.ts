import 'server-only';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {NextRequest} from 'next/server';
import {TreasuryError} from './transactions';

// Only the explicitly authorised account can start or use synthetic sessions.
export const LOAD_TEST_OWNER='andyizyfleur';
export const digestToken=(token:string)=>createHash('sha256').update(token).digest('hex');
export function sessionToken(request:NextRequest){const token=request.cookies.get('chicken_session')?.value;if(!token||!/^[a-f0-9]{64}$/.test(token))throw new TreasuryError('AUTH_REQUIRED');return token;}
export function sameOrigin(request:NextRequest){try{return new URL(request.headers.get('origin')||request.headers.get('referer')||'').host===(request.headers.get('x-forwarded-host')||request.headers.get('host'));}catch{return false;}}
export async function ownerId(tx:PoolClient,token:string){
 const {rows}=await tx.query<{player_id:string}>('SELECT s.player_id FROM demo_sessions s JOIN demo_accounts a ON a.player_id=s.player_id WHERE s.token_hash=$1 AND a.username=$2',[digestToken(token),LOAD_TEST_OWNER]);
 if(!rows[0])throw new TreasuryError('AUTH_REQUIRED');return rows[0].player_id;
}
export async function authenticatedPlayer(tx:PoolClient,request:NextRequest,token:string){
 const synthetic=request.headers.get('x-load-player');
 if(synthetic!==null){
  if(!sameOrigin(request)||!/^[a-f0-9]{64}$/.test(synthetic))throw new TreasuryError('AUTH_REQUIRED');
  const result=await tx.query<{player_id:string}>(`SELECT p.player_id FROM demo_load_players p
   JOIN demo_load_runs r ON r.id=p.run_id AND r.state='active' AND r.expires_at>now()
   JOIN demo_sessions s ON s.player_id=r.owner_id JOIN demo_accounts a ON a.player_id=s.player_id
   WHERE p.token_hash=$1 AND s.token_hash=$2 AND a.username=$3`,[digestToken(synthetic),digestToken(token),LOAD_TEST_OWNER]);
  if(!result.rows[0])throw new TreasuryError('AUTH_REQUIRED');return result.rows[0].player_id;
 }
 const result=await tx.query<{player_id:string}>('SELECT s.player_id FROM demo_sessions s JOIN demo_accounts a ON a.player_id=s.player_id WHERE s.token_hash=$1',[digestToken(token)]);
 if(!result.rows[0])throw new TreasuryError('AUTH_REQUIRED');return result.rows[0].player_id;
}
