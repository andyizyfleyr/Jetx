/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),Module=require('node:module'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../lib/dbPool.ts'),'utf8').replace("import 'server-only';",'');
const m=new Module(path.join(process.cwd(),'pool-config-test.cjs'));m.filename=path.join(process.cwd(),'pool-config-test.cjs');m.paths=Module._nodeModulePaths(process.cwd());m._compile(ts.transpile(src,{module:ts.ModuleKind.CommonJS}),m.filename);
const {databasePoolConfig}=m.exports;
test('only Neon pooled endpoint increases the per-instance pool',()=>{
 assert.deepEqual(databasePoolConfig('postgresql://u:p@ep-example-pooler.us-east-2.aws.neon.tech/db'),{kind:'neon_pooler',max:5});
 for(const url of ['postgres://u:p@ep-example.us-east-2.aws.neon.tech/db','postgres://u:p@localhost/db','postgres://u:p@ep-fake-pooler.neon.tech.evil.test/db','postgres://u:p@ep-fake-pooler.neon.tech/db?host=localhost','invalid'])assert.equal(databasePoolConfig(url).max,3);
});
