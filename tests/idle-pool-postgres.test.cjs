/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript'),{Pool}=require('pg');
const url=process.env.TEST_DATABASE_URL;
test('idle connection loss is logged safely and the pool recovers',{skip:!url,timeout:10000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'idle-pool-'));const src=fs.readFileSync(path.resolve(__dirname,'../lib/dbPool.ts'),'utf8').replace("import 'server-only';",'');
 let js=ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}).replace('require("pg")',`require(${JSON.stringify(require.resolve('pg'))})`);fs.writeFileSync(path.join(dir,'dbPool.cjs'),js);
 const previous=process.env.DATABASE_URL,prevPool=globalThis.jetxDatabasePool,admin=new Pool({connectionString:url});let pool,logging=console.error,logs=[];
 try{
  process.env.DATABASE_URL=url;delete globalThis.jetxDatabasePool;console.error=(message)=>logs.push(String(message));pool=require(path.join(dir,'dbPool.cjs')).databasePool();
  const pid=(await pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const event=new Promise(resolve=>pool.once('error',resolve));await admin.query('SELECT pg_terminate_backend($1)',[pid]);await event;
  assert.ok(logs.some(line=>JSON.parse(line).event==='pool_idle_client_error'));assert.ok(logs.every(line=>!line.includes(url)));
  const result=await pool.query('SELECT 1 AS n');assert.equal(result.rows[0].n,1);
 }finally{console.error=logging;if(pool)await pool.end();await admin.end();globalThis.jetxDatabasePool=prevPool;if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;fs.rmSync(dir,{recursive:true,force:true});}
});
