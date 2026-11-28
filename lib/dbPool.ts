import 'server-only';
import {Pool} from 'pg';

// Reuse a small pool within the same Node process, including across route
// bundles. Serverless instances still each have their own separate pool.
const globalPool = globalThis as typeof globalThis & {jetxDatabasePool?: Pool};
export function databasePool():Pool|null {
 if(!process.env.DATABASE_URL)return null;
 return globalPool.jetxDatabasePool ??= new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});
}
