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
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
