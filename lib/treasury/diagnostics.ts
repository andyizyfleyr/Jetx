import 'server-only';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {TransactionTiming} from './transactions';

// Never log error messages, SQL, user data, request bodies, credentials or URLs.
// Only bounded, allowlisted metadata can be displayed in load-test results.
export function failureDetails(error:unknown,timing:TransactionTiming,route:'skyjet'|'chicken'|'load-test',method:'GET'|'POST',started:number,pool?:Pool|null){
 const reference=randomUUID();
 const candidate=error && typeof error==='object' && 'code' in error ? (error as {code?:unknown}).code : undefined;
 const code=typeof candidate==='string'&&/^[A-Z0-9]{5}$/.test(candidate)?candidate:undefined;
 const phase=timing.phase??'REQUEST';
 const internal=typeof candidate==='string'&&['UNAVAILABLE','TREASURY_NOT_INITIALIZED','IDEMPOTENCY_CONFLICT','BET_ALREADY_EXISTS'].includes(candidate)?candidate:undefined;
 const message=error instanceof Error?error.message:'';
 // pg-pool uses distinct fixed messages for queue and new-connection timeouts.
 // We compare locally but never expose or log the message itself.
 const timeout=message==='timeout exceeded when trying to connect'?'POOL_QUEUE_TIMEOUT':message==='Connection terminated due to connection timeout'?'POOL_CONNECT_TIMEOUT':undefined;
 const diagnostic=timing.poolFailure??(timeout?`${phase}_${timeout}`:`${phase}_${code?`CODE_${code}`:internal?`APP_${internal}`:error instanceof TypeError?'TYPE_ERROR':'ERROR'}`);
 const duration=(v:number|undefined)=>v===undefined?undefined:Math.max(0,Math.round(v));
 const event={event:'game_request_failed',reference,route,method,phase,diagnostic,code,internal_error:internal,
  elapsed_ms:duration(performance.now()-started),pool_ms:duration(timing.poolMs),acquisition_ms:duration(timing.acquireMs),
  row_ms:duration(timing.rowMs),player_ms:duration(timing.playerMs),schedule_ms:duration(timing.scheduleMs),pool_fresh:timing.poolFresh,
  pool_total:pool?.totalCount,pool_idle:pool?.idleCount,pool_waiting:pool?.waitingCount,rollback_failed:timing.rollbackFailed||undefined};
 return {reference,diagnostic,event};
}
export function failureTiming(timing:TransactionTiming,started:number){
 const parts=[`app;dur=${(performance.now()-started).toFixed(1)}`];
 for(const [name,value] of [['acquisition',timing.acquireMs],['pool',timing.poolMs],['commun',timing.rowMs],['joueur',timing.playerMs],['calendrier',timing.scheduleMs]] as const)
  if(value!==undefined)parts.push(`${name};dur=${value.toFixed(1)}`);
 if(timing.poolMs!==undefined&&timing.poolFresh!==undefined)parts.push(`${timing.poolFresh?'nouvelle':'reutilisee'};dur=${timing.poolMs.toFixed(1)}`);
 return parts.join(', ');
}
