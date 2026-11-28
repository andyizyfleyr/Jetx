/* eslint-disable @typescript-eslint/no-require-imports */
// Only against a disposable app and database.
const {test}=require('node:test'),assert=require('node:assert/strict'),{Pool}=require('pg'),{randomUUID,randomBytes,createHash}=require('node:crypto');
test('load sessions require the authorised account and stop safely',{skip:!process.env.TEST_APP_URL||!process.env.TEST_DATABASE_URL},async()=>{
 const base=process.env.TEST_APP_URL,db=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 const call=async(path,{cookie,body,origin=base,synthetic}={})=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{'content-type':'application/json',origin}:{}),...(synthetic?{'x-load-player':synthetic,referer:origin+'/test-charge'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 await fetch(base+'/api/account');
 const owner=randomUUID(),other=randomUUID(),token=randomBytes(32).toString('hex'),otherToken=randomBytes(32).toString('hex'),hash=t=>createHash('sha256').update(t).digest('hex');
 let actualOwner=owner;
 try{
  const created=await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,'andyizyfleur','test','test') ON CONFLICT(username) DO UPDATE SET username=EXCLUDED.username RETURNING player_id",[owner]);actualOwner=created.rows[0].player_id;
  await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,$2,'test','test')",[other,'other_'+randomBytes(6).toString('hex')]);
  await db.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2),($3,$4)',[hash(token),actualOwner,hash(otherToken),other]);
  const ownerCookie='chicken_session='+token,otherCookie='chicken_session='+otherToken;
  assert.equal((await call('/api/load-test')).status,401);assert.equal((await call('/api/load-test',{cookie:otherCookie})).status,401);
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'start'},origin:'https://attacker.example'})).status,403);
  const original=await call('/api/pilot-chicken',{cookie:ownerCookie});assert.equal(original.status,200);
  const starts=await Promise.all(Array.from({length:2},()=>call('/api/load-test',{cookie:ownerCookie,body:{kind:'start'}})));assert.deepEqual(starts.map(x=>x.status).sort(),[200,409]);const started=starts.find(x=>x.status===200);const runId=started.data.runId;
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'start'}})).status,409);
  const held=await db.connect();let added;try{await held.query('BEGIN');await held.query('SELECT id FROM demo_treasury WHERE id=1 FOR KEY SHARE');await held.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,80283719))',[other]);added=await Promise.race([call('/api/load-test',{cookie:ownerCookie,body:{kind:'add',runId,count:2}}),new Promise((_,reject)=>setTimeout(()=>reject(Error('session creation blocked by another player')),2500))]);}finally{await held.query('ROLLBACK');held.release();}
  assert.equal(added.status,200);assert.equal(added.data.tokens.length,2);const synthetic=added.data.tokens[0];
  assert.equal((await call('/api/pilot-chicken',{cookie:otherCookie,synthetic})).status,401);
  assert.equal((await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic,origin:'https://attacker.example'})).status,401);
  assert.equal((await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic:'a'.repeat(64)})).status,401);
  const chicken=await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic});assert.equal(chicken.status,200);assert.equal(chicken.data.balance,30000);
  const game=await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic,body:{kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false}});assert.equal(game.status,200);assert.equal(game.data.balance,29500);
  const sky=await call('/api/skyjet',{cookie:ownerCookie,synthetic});assert.equal(sky.status,200);assert.equal(sky.data.balance,29500);
  const ownerBalance=await call('/api/pilot-chicken',{cookie:ownerCookie});assert.equal(ownerBalance.status,200);assert.equal(ownerBalance.data.balance,original.data.balance);
  await db.query('UPDATE demo_load_runs SET player_count=999 WHERE id=$1',[runId]);
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'add',runId,count:2}})).status,409);
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'add',runId,count:26}})).status,400);
  assert.equal((await call('/api/load-test',{cookie:otherCookie,body:{kind:'stop',runId}})).status,401);
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'stop',runId}})).status,200);
  assert.equal((await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic})).status,401);
  assert.equal((await db.query('SELECT count(*)::int n FROM demo_load_players WHERE run_id=$1',[runId])).rows[0].n,0);
  const again=await call('/api/load-test',{cookie:ownerCookie,body:{kind:'start'}});const next=await call('/api/load-test',{cookie:ownerCookie,body:{kind:'add',runId:again.data.runId,count:1}});
  await db.query("UPDATE demo_load_runs SET expires_at=now()-interval '1 second' WHERE id=$1",[again.data.runId]);
  assert.equal((await call('/api/pilot-chicken',{cookie:ownerCookie,synthetic:next.data.tokens[0]})).status,401);
  assert.equal((await call('/api/load-test',{cookie:ownerCookie,body:{kind:'reset'}})).status,200);
  assert.equal((await db.query('SELECT count(*)::int n FROM demo_load_players WHERE run_id=$1',[again.data.runId])).rows[0].n,0);
 }finally{await db.query('DELETE FROM demo_sessions WHERE token_hash=ANY($1::text[])',[[hash(token),hash(otherToken)]]);await db.end();}
});
