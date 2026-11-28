/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test'),assert=require('node:assert/strict');
const {options,summarize}=require('../scripts/test-charge.cjs');

test('charge test requires explicit confirmation, safe URL and bounded stages',()=>{
 assert.throws(()=>options(['--url','https://example.com']));
 assert.throws(()=>options(['--url','http://example.com','--confirmer']));
 assert.throws(()=>options(['--url','https://example.com/path','--confirmer']));
 assert.throws(()=>options(['--url','https://example.com','--paliers','100,50','--confirmer']));
 assert.throws(()=>options(['--url','https://example.com','--paliers','1001','--confirmer']));
 assert.deepEqual(options(['--url','http://127.0.0.1:3034','--paliers','2,4','--duree','3','--confirmer']),{base:'http://127.0.0.1:3034',stages:[2,4],seconds:3});
});
test('percentile and error summaries are deterministic',()=>{
 assert.deepEqual(summarize([{ms:40,code:'200'},{ms:10,code:'409:INVALID_ROUND'},{ms:20,code:'200'}]),{requetes:3,codes:{'200':2,'409:INVALID_ROUND':1},p50_ms:20,p95_ms:20,p99_ms:20});
});

test('load generator stops on repeated server errors and writes a secret-free report',{timeout:15000},async()=>{
 const http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'load-script-test-'));
 const server=http.createServer((req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/api/account'&&req.method==='POST'){res.setHeader('Set-Cookie','chicken_session='+('a'.repeat(64))+'; HttpOnly; Path=/');res.end('{"ok":true}');}
  else{res.statusCode=503;res.end('{"error":"UNAVAILABLE"}');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const script=path.resolve(__dirname,'../scripts/test-charge.cjs'),child=spawn(process.execPath,[script,'--url',`http://127.0.0.1:${server.address().port}`,'--paliers','30','--duree','5','--confirmer'],{cwd:tmp});
  let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  const exit=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve)});assert.equal(exit,1);assert.match(output,/ARRÊT/);
  const file=(await fs.readdir(tmp)).find(f=>f.startsWith('rapport-charge-'));assert.ok(file);
  const content=await fs.readFile(path.join(tmp,file),'utf8'),report=JSON.parse(content);
  assert.match(report.motif_arret,/erreurs/);assert.ok(report.comptes_confirmes>0);assert.ok(report.paliers.some(p=>!p.termine));assert.doesNotMatch(content,/chicken_session|aaaaaaaaaaaaaaaaaaaa|motdepasse/);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(tmp,{recursive:true,force:true});}
});
