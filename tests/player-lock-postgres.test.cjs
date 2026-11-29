/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID,randomBytes}=require('node:crypto'),{Pool}=require('pg'),ts=require('typescript');
const url=process.env.TEST_DATABASE_URL,root=path.resolve(__dirname,'..');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const timeout=ms=>new Promise(r=>setTimeout(r,ms));
test('player transactions overlap different players, serialize same player and exclude legacy lock',{skip:!url,timeout:20000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'player-lock-')),src=fs.readFileSync(path.join(root,'lib/treasury/transactions.ts'),'utf8').replace("import 'server-only';",'');
 fs.writeFileSync(path.join(dir,'transactions.cjs'),ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}));
 const {withTreasuryTransaction,withPlayerTreasuryTransaction}=require(path.join(dir,'transactions.cjs'));
 const schema='lock_'+randomBytes(8).toString('hex'),admin=new Pool({connectionString:url});let pool;const tasks=[],release=deferred(),releaseLegacy=deferred();
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:8});await pool.query('CREATE TABLE demo_treasury (id smallint PRIMARY KEY); INSERT INTO demo_treasury VALUES (1)');
  const first=randomUUID(),second=randomUUID(),entered=deferred(),otherEntered=deferred(),sameEntered=deferred(),legacyEntered=deferred();
  tasks.push(withPlayerTreasuryTransaction(pool,async()=>first,async()=>{entered.resolve();await release.promise;}));await entered.promise;
  tasks.push(withPlayerTreasuryTransaction(pool,async()=>second,async()=>{otherEntered.resolve();}));
  assert.equal(await Promise.race([otherEntered.promise.then(()=>true),timeout(1500).then(()=>false)]),true,'different players should proceed concurrently');
  tasks.push(withPlayerTreasuryTransaction(pool,async()=>first,async()=>{sameEntered.resolve();}));
  await timeout(100);
  tasks.push(withTreasuryTransaction(pool,async()=>{legacyEntered.resolve();}));
  assert.equal(await Promise.race([sameEntered.promise.then(()=>true),timeout(150).then(()=>false)]),false,'same player must wait');
  assert.equal(await Promise.race([legacyEntered.promise.then(()=>true),timeout(150).then(()=>false)]),false,'legacy transaction must wait for player transactions');
  release.resolve();await Promise.all(tasks);assert.equal(await Promise.race([sameEntered.promise.then(()=>true),timeout(1500).then(()=>false)]),true);assert.equal(await Promise.race([legacyEntered.promise.then(()=>true),timeout(1500).then(()=>false)]),true);
  // The reverse direction matters during rolling deployment, too.
  const legacyHeld=deferred(),playerAfterLegacy=deferred();
  const a=withTreasuryTransaction(pool,async()=>{legacyHeld.resolve();await releaseLegacy.promise;});tasks.push(a);await legacyHeld.promise;
  const b=withPlayerTreasuryTransaction(pool,async()=>first,async()=>{playerAfterLegacy.resolve();});tasks.push(b);
  assert.equal(await Promise.race([playerAfterLegacy.promise.then(()=>true),timeout(150).then(()=>false)]),false,'new player must wait for old exclusive version');
  releaseLegacy.resolve();await Promise.all([a,b]);assert.equal(await Promise.race([playerAfterLegacy.promise.then(()=>true),timeout(1500).then(()=>false)]),true);
 }finally{release.resolve();releaseLegacy.resolve();await Promise.allSettled(tasks);if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();fs.rmSync(dir,{recursive:true,force:true});}
});

test('shared schedule locks overlap but still exclude a mode change',{skip:!url,timeout:10000},async()=>{
 const pool=new Pool({connectionString:url,max:3}),a=await pool.connect(),b=await pool.connect(),c=await pool.connect();
 try{
  for(const client of [a,b,c])await client.query('BEGIN');
  await a.query('SELECT pg_advisory_xact_lock_shared($1)',[194851277]);
  assert.equal((await b.query('SELECT pg_try_advisory_xact_lock_shared($1) AS ok',[194851277])).rows[0].ok,true);
  assert.equal((await c.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[194851277])).rows[0].ok,false);
  await a.query('COMMIT');await b.query('COMMIT');
  assert.equal((await c.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[194851277])).rows[0].ok,true);await c.query('COMMIT');
 }finally{for(const client of [a,b,c]){try{await client.query('ROLLBACK');}catch{}client.release();}await pool.end();}
});

test('optimized schedule read holds the shared lock even with no events',{skip:!url,timeout:10000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-lock-'));
 const transpile=(name)=>ts.transpile(fs.readFileSync(path.join(root,'lib',`${name}.ts`),'utf8').replace("import 'server-only';",''),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
 fs.writeFileSync(path.join(dir,'sharedRounds.cjs'),transpile('sharedRounds'));
 let source=transpile('modeStore').replace('require("./sharedRounds")','require("./sharedRounds.cjs")').replace('require("./dbPool")','require("./dbPool.cjs")');
 fs.writeFileSync(path.join(dir,'modeStore.cjs'),source);fs.writeFileSync(path.join(dir,'dbPool.cjs'),'exports.databasePool=()=>null;');
 const {readScheduleLocked}=require(path.join(dir,'modeStore.cjs'));
 const schema='schedule_'+randomBytes(8).toString('hex'),admin=new Pool({connectionString:url});let pool,a,b;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:url,options:`-c search_path=${schema}`});await pool.query('CREATE TABLE skyjet_mode_events(effective_id bigint PRIMARY KEY,start_ms double precision NOT NULL,mode text NOT NULL,crash_override double precision)');
  a=await pool.connect();b=await pool.connect();await a.query('BEGIN');await b.query('BEGIN');
  const snapshot=await readScheduleLocked(a);assert.ok(snapshot.rounds.length>0);
  assert.equal((await b.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[194851277])).rows[0].ok,false,'mode change must wait for empty schedule read');
  await a.query('COMMIT');assert.equal((await b.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[194851277])).rows[0].ok,true);await b.query('COMMIT');
 }finally{if(a){await a.query('ROLLBACK');a.release();}if(b){await b.query('ROLLBACK');b.release();}if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();fs.rmSync(dir,{recursive:true,force:true});}
});
