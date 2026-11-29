/* eslint-disable @typescript-eslint/no-require-imports */
// Destroys all player data: ONLY run against a dedicated throwaway database.
const {test}=require('node:test'),assert=require('node:assert/strict'),{Pool}=require('pg'),{randomUUID,randomBytes,createHash}=require('node:crypto');
test('reset requires owner, backup and confirmation; preserves owner balance atomically',{skip:!process.env.RESET_TEST_DATABASE_URL||!process.env.RESET_TEST_APP_URL},async()=>{
 const db=new Pool({connectionString:process.env.RESET_TEST_DATABASE_URL}),base=process.env.RESET_TEST_APP_URL,owner=randomUUID(),other=randomUUID(),token=randomBytes(32).toString('hex'),otherToken=randomBytes(32).toString('hex'),hash=t=>createHash('sha256').update(t).digest('hex');
 const request=async(ck,body={confirmation:'SUPPRIMER',backup:true},origin=base)=>{const r=await fetch(base+'/api/admin/reset-players',{method:'POST',headers:{origin,'content-type':'application/json',...(ck?{cookie:`chicken_session=${ck}`}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json()}};
 try{
  await fetch(base+'/api/account');
  for(const [id,name] of [[owner,'andyizyfleur'],[other,'another']])await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,$2,'s','h')",[id,name]);
  for(const [id,t] of [[owner,token],[other,otherToken]])await db.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2)',[hash(t),id]);
  await db.query('INSERT INTO demo_shared_wallets(player_id,balance) VALUES($1,123456),($2,777)',[owner,other]);
  await db.query("INSERT INTO demo_wallets(player_id,game,balance) VALUES($1,'skyjet',100),($2,'skyjet',200)",[owner,other]);
  await db.query("INSERT INTO demo_chicken_state(player_id,state) VALUES($1,'{}'),($2,'{}')",[owner,other]);
  assert.equal((await request()).status,401);assert.equal((await request(otherToken)).status,401);assert.equal((await request(token,{confirmation:'SUPPRIMER',backup:false})).status,400);assert.equal((await request(token,undefined,'https://evil.example')).status,403);
  // Unknown dependency must abort rather than cascade into unexpected data.
  await db.query('CREATE TABLE reset_guard (bet_id uuid REFERENCES demo_wagers(bet_id))');
  assert.equal((await request(token)).status,503);
  assert.equal(Number((await db.query('SELECT count(*) FROM demo_accounts')).rows[0].count),2);
  await db.query('DROP TABLE reset_guard');
  const result=await request(token);assert.equal(result.status,200);assert.equal(result.data.removedAccounts,1);
  assert.deepEqual((await db.query('SELECT username FROM demo_accounts')).rows.map(r=>r.username),['andyizyfleur']);
  assert.equal((await db.query('SELECT balance::text FROM demo_shared_wallets WHERE player_id=$1',[owner])).rows[0].balance,'123456');
  assert.equal(Number((await db.query('SELECT count(*) FROM demo_sessions WHERE player_id=$1',[owner])).rows[0].count),1);
  assert.equal(Number((await db.query('SELECT count(*) FROM demo_chicken_state')).rows[0].count),0);
  assert.equal(Number((await db.query('SELECT count(*) FROM demo_wallets WHERE player_id=$1',[owner])).rows[0].count),1);
 }finally{await db.end();}
});
