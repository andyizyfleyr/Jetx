import 'server-only';
import {Pool} from 'pg';

// Reuse a small pool within the same Node process, including across route
// bundles. Serverless instances still each have their own separate pool.
const globalPool = globalThis as typeof globalThis & {jetxDatabasePool?: Pool};
export function databasePool():Pool|null {
 if(!process.env.DATABASE_URL)return null;
 if(!globalPool.jetxDatabasePool){
  const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});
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
