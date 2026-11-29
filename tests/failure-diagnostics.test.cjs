/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'failure-diagnostics-'));
const src=fs.readFileSync(path.resolve(__dirname,'../lib/treasury/diagnostics.ts'),'utf8').replace("import 'server-only';",'');
fs.writeFileSync(path.join(dir,'diagnostics.cjs'),ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}));
const {failureDetails,failureTiming}=require(path.join(dir,'diagnostics.cjs'));
test('failure details capture safe phase, code, timings and pool state without secrets',()=>{
 const e=Object.assign(new Error('secret password and private SQL'),{code:'42P01',detail:'secret payload'}),timing={phase:'SETTLEMENT_CLAIM',poolMs:12,acquireMs:30,rollbackFailed:true};
 const info=failureDetails(e,timing,'skyjet','GET',performance.now()-100,{totalCount:3,idleCount:0,waitingCount:4});
 assert.equal(info.diagnostic,'SETTLEMENT_CLAIM_CODE_42P01');assert.equal(info.event.pool_waiting,4);assert.equal(info.event.rollback_failed,true);assert.match(info.reference,/^[a-f0-9-]{36}$/);
 assert.doesNotMatch(JSON.stringify(info),/secret|password|private|payload/);
 assert.match(failureTiming(timing,performance.now()),/pool;dur=12.0/);assert.doesNotMatch(failureTiming(timing,performance.now()),/joueur;dur=0/);
});
test('initialization timeouts are recognized without logging their text',()=>{
 const info=failureDetails(new Error('timeout exceeded when trying to connect'),{phase:'SCHEMA_INIT'},'chicken','GET',performance.now());
 assert.equal(info.diagnostic,'SCHEMA_INIT_POOL_QUEUE_TIMEOUT');assert.doesNotMatch(JSON.stringify(info),/timeout exceeded when trying to connect/);
});
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
