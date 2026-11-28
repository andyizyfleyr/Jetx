/* eslint-disable @typescript-eslint/no-require-imports */
// Run only against an isolated disposable server and database.
const {Pool}=require('pg');const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
test('global Chicken mode applies only to new games and keeps Easy odds', {skip:!process.env.TEST_APP_URL},async()=>{
 const base=process.env.TEST_APP_URL;
 async function request(path,body,cookie,origin=base){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'content-type':'application/json',origin}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 async function account(){const a=await request('/api/account',{action:'register',username:'m'+randomUUID().replaceAll('-','').slice(0,15),password:'motdepasse_test123'});assert.equal(a.status,200);return a.cookie;}
 const first=await account(),second=await account();
 assert.equal((await request('/api/chicken-mode')).status,401);
 assert.equal((await request('/api/chicken-mode',{difficulty:'Easy'},first,'https://evil.example')).status,403);
 assert.equal((await request('/api/chicken-mode',{difficulty:'Wrong'},first)).status,400);
 await request('/api/chicken-mode',{difficulty:'Hard'},first);
 const start={kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false};
 const active=await request('/api/pilot-chicken',start,first);assert.equal(active.data.difficulty,'Hard');assert.equal(active.data.oddsDifficulty,'Easy');
 const changed=await request('/api/chicken-mode',{difficulty:'Medium'},second);assert.equal(changed.data.difficulty,'Medium');
 assert.equal((await request('/api/chicken-mode',undefined,first)).data.difficulty,'Medium');
 assert.equal((await request('/api/pilot-chicken',undefined,first)).data.difficulty,'Hard');
 const next=await request('/api/pilot-chicken',{...start,id:randomUUID()},second);assert.equal(next.data.difficulty,'Medium');assert.equal(next.data.oddsDifficulty,'Easy');
 const cash=await request('/api/pilot-chicken',{kind:'cash',id:randomUUID()},first);assert.equal(cash.status,200);
 const replay=await request('/api/pilot-chicken',{...start,id:randomUUID()},first);assert.equal(replay.data.difficulty,'Medium');
});

test('mode reads do not wait for the wallet lock', {skip:!process.env.TEST_APP_URL||!process.env.TEST_DATABASE_URL},async()=>{
 const base=process.env.TEST_APP_URL,db=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 const r=await fetch(base+'/api/account',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({action:'register',username:'r'+randomUUID().replaceAll('-','').slice(0,15),password:'motdepasse_test123'})});
 assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0],client=await db.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT id FROM demo_treasury WHERE id=1 FOR UPDATE');
  const response=await fetch(base+'/api/chicken-mode',{headers:{cookie},signal:AbortSignal.timeout(2000)});
  assert.equal(response.status,200);assert.ok(['Easy','Medium','Hard','Hardcore'].includes((await response.json()).difficulty));
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});
