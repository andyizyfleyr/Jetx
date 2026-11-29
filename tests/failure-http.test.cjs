/* eslint-disable @typescript-eslint/no-require-imports */
// Destructive fault injection: explicitly opt in against a disposable local DB.
const {test}=require('node:test'),assert=require('node:assert/strict'),{Pool}=require('pg'),{randomBytes,createHash,randomUUID}=require('node:crypto');
const base=process.env.TEST_APP_URL,url=process.env.TEST_DATABASE_URL,enabled=process.env.ALLOW_DISPOSABLE_FAILURE_TEST==='1'&&base&&url&&['localhost','127.0.0.1'].includes(new URL(base).hostname)&&['localhost','127.0.0.1'].includes(new URL(url).hostname);
test('HTTP diagnostics identify local DB failure without leaking details',{skip:!enabled,timeout:20000},async()=>{
 const db=new Pool({connectionString:url}),token=randomBytes(32).toString('hex'),hash=createHash('sha256').update(token).digest('hex');let runId,renamed=false,renamedRuns=false;
 const req=async(path,body,synthetic)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie:'chicken_session='+token,origin:base,referer:base+'/test-charge',...(body?{'content-type':'application/json'}:{}),...(synthetic?{'x-load-player':synthetic}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),timing:r.headers.get('server-timing')};};
 try{
  await fetch(base+'/api/account');const owner=await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,'andyizyfleur','test','test') ON CONFLICT(username) DO UPDATE SET username=EXCLUDED.username RETURNING player_id",[randomUUID()]);
  await db.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2)',[hash,owner.rows[0].player_id]);
  await req('/api/load-test',{kind:'reset'});const start=await req('/api/load-test',{kind:'start'});assert.equal(start.status,200);runId=start.data.runId;
  const added=await req('/api/load-test',{kind:'add',runId,count:1}),player=added.data.tokens[0];assert.equal((await req('/api/skyjet',null,player)).status,200);
  await db.query('ALTER TABLE demo_skyjet_bets RENAME TO diagnostic_hidden_bets');renamed=true;
  const failure=await req('/api/skyjet',null,player);assert.equal(failure.status,503);assert.equal(failure.data.error,'UNAVAILABLE');assert.equal(failure.data.diagnostic,'SETTLEMENT_CLAIM_CODE_42P01');assert.match(failure.data.reference,/^[a-f0-9-]{36}$/);assert.match(failure.timing,/app;dur=/);assert.match(failure.timing,/pool;dur=/);assert.doesNotMatch(JSON.stringify(failure.data),/demo_skyjet_bets|postgres|token/);
  const normal=await req('/api/skyjet');assert.equal(normal.status,503);assert.deepEqual(normal.data,{error:'UNAVAILABLE'});
  await db.query('ALTER TABLE diagnostic_hidden_bets RENAME TO demo_skyjet_bets');renamed=false;
  assert.equal((await req('/api/skyjet',null,player)).status,200);
  await db.query('ALTER TABLE demo_load_runs RENAME TO diagnostic_hidden_runs');renamedRuns=true;
  const control=await req('/api/load-test',{kind:'add',runId,count:1});assert.equal(control.status,503);assert.equal(control.data.diagnostic,'LOAD_CONTROL_CODE_42P01');assert.match(control.data.reference,/^[a-f0-9-]{36}$/);
  await db.query('ALTER TABLE diagnostic_hidden_runs RENAME TO demo_load_runs');renamedRuns=false;
 }finally{if(renamedRuns)await db.query('ALTER TABLE diagnostic_hidden_runs RENAME TO demo_load_runs');if(renamed)await db.query('ALTER TABLE diagnostic_hidden_bets RENAME TO demo_skyjet_bets');if(runId)await req('/api/load-test',{kind:'stop',runId});await db.query('DELETE FROM demo_sessions WHERE token_hash=$1',[hash]);await db.end();}
});
