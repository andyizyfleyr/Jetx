/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pool-diagnostic-'));
const src=fs.readFileSync(path.resolve(__dirname,'../lib/treasury/transactions.ts'),'utf8').replace("import 'server-only';",'');
fs.writeFileSync(path.join(dir,'transactions.cjs'),ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}));
const {withTreasuryTransaction}=require(path.join(dir,'transactions.cjs'));
test('connection failures are classified without exposing database errors',async()=>{
 for(const [message,code] of [['timeout exceeded when trying to connect','POOL_QUEUE_TIMEOUT'],['Connection terminated due to connection timeout','POOL_CONNECT_TIMEOUT'],['secret database error','POOL_CONNECT_ERROR']]){
  const timing={};await assert.rejects(withTreasuryTransaction({connect:async()=>{throw Error(message)}},async()=>{},timing));assert.equal(timing.poolFailure,code);assert.ok(timing.poolMs>=0);
 }
});
test('records whether a checked-out connection is new or reused',async()=>{
 for(const fresh of [true,false]){const timing={},client={query:async()=>({rowCount:1}),release(){},[Symbol.for('jetx.pool.checkout')]:fresh};await withTreasuryTransaction({connect:async()=>client},async()=>{},timing);assert.equal(timing.poolFresh,fresh);}
});

test('rollback failure preserves the original error and discards the connection',async()=>{
 const timing={},original=Object.assign(Error('private original'),{code:'42P01'});let releaseCount=0,releaseArg;
 const client={query:async q=>{if(q==='ROLLBACK')throw Error('private rollback');if(q.startsWith('SELECT id'))return {rowCount:1};return {}},release(arg){releaseCount++;releaseArg=arg;}};
 await assert.rejects(withTreasuryTransaction({connect:async()=>client},async()=>{timing.phase='SNAPSHOT_READ';throw original;},timing),e=>e===original);
 assert.equal(timing.rollbackFailed,true);assert.equal(timing.phase,'SNAPSHOT_READ');assert.equal(releaseCount,1);assert.equal(releaseArg,true);
});

test('connection holding and repeated phases are measured without affecting release',async()=>{
 const {markPhase}=require(path.join(dir,'transactions.cjs'));const timing={};let released=0;
 const client={query:async q=>q.startsWith('SELECT id')?{rowCount:1}:{},release(){released++}};
 await withTreasuryTransaction({connect:async()=>client},async()=>{markPhase(timing,'WALLET_INIT');await new Promise(r=>setTimeout(r,5));markPhase(timing,'ACTION');markPhase(timing,'WALLET_INIT');},timing);
 assert.ok(timing.holdMs>=5);assert.ok(timing.phaseMs.WALLET_INIT>=5);assert.ok(timing.phaseMs.COMMIT>=0);assert.equal(released,1);
});

test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
