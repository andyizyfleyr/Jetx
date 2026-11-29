import 'server-only';
import {Pool} from 'pg';


export type DatabaseConnectionKind='neon_pooler'|'neon_direct'|'other';
/** Only returns a coarse classification; never return or log a URL or host. */
export function databasePoolConfig(connectionString:string|undefined):{kind:DatabaseConnectionKind;max:number}{
 try{
  const url=new URL(connectionString||'');
  const host=url.hostname.toLowerCase();
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.searchParams.has('host')||!host.endsWith('.neon.tech'))return {kind:'other',max:3};
  if(host.split('.')[0].endsWith('-pooler'))return {kind:'neon_pooler',max:5};
  return {kind:'neon_direct',max:3};
 }catch{return {kind:'other',max:3};}
}

// Reuse a small pool within the same Node process, including across route
// bundles. Serverless instances still each have their own separate pool.
// Only Neon pooled URLs get a conservative 3→5 increase; direct or unknown
// URLs remain at 3. This is per instance, not a global connection budget.
const globalPool = globalThis as typeof globalThis & {jetxDatabasePool?: Pool};
export function databasePool():Pool|null {
 if(!process.env.DATABASE_URL)return null;
 if(!globalPool.jetxDatabasePool){
  const pool=new Pool({connectionString:process.env.DATABASE_URL,max:databasePoolConfig(process.env.DATABASE_URL).max,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});
  // Tag each checkout, including those used by pool.query. Symbols keep the
  // markers shared across Next route bundles without exposing credentials.
  const fresh=Symbol.for('jetx.pool.fresh'),checkout=Symbol.for('jetx.pool.checkout');
  type Marked={ [key:symbol]:boolean|undefined };
  // pg emits errors for disconnected idle clients. Without this handler an
  // idle disconnect can terminate the process instead of letting pg replace it.
  pool.on('error',error=>{
   const raw=(error as Error & {code?:unknown}).code;
   const code=typeof raw==='string'&&/^[A-Z0-9]{1,10}$/.test(raw)?raw:undefined;
   console.error(JSON.stringify({event:'pool_idle_client_error',code,pool_total:pool.totalCount,pool_idle:pool.idleCount,pool_waiting:pool.waitingCount}));
  });
  pool.on('connect',client=>{(client as unknown as Marked)[fresh]=true;});
  pool.on('acquire',client=>{const marked=client as unknown as Marked;marked[checkout]=marked[fresh]===true;marked[fresh]=false;});
  globalPool.jetxDatabasePool=pool;
 }
 return globalPool.jetxDatabasePool;
}
