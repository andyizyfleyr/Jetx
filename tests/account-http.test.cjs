/* eslint-disable @typescript-eslint/no-require-imports */
// TEST_APP_URL must point to an isolated disposable server and database.
const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID,randomBytes,createHash}=require('node:crypto');const {Pool}=require('pg');
test('account preserves guest balance across devices', {skip: !process.env.TEST_APP_URL || !process.env.TEST_DATABASE_URL}, async()=>{const base=process.env.TEST_APP_URL,user='u'+randomUUID().replaceAll('-','').slice(0,15),password='motdepasse_test123';let cookie='';
async function req(path,body,ck=cookie){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'content-type':'application/json','origin':base}:{}),...(ck?{cookie:ck}:{})},...(body?{body:JSON.stringify(body)}:{})});const set=r.headers.get('set-cookie');return {status:r.status,data:await r.json(),cookie:set?.split(';')[0]};}
let a=await req('/api/pilot-chicken');assert.equal(a.status,401);
a=await req('/api/skyjet',{kind:'place',id:randomUUID(),slot:0,amount:20000,autoTarget:null});assert.equal(a.status,401);
const token=randomBytes(32).toString('hex'),player=randomUUID();const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
try {await pool.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2)',[createHash('sha256').update(token).digest('hex'),player]);await pool.query('INSERT INTO demo_shared_wallets(player_id,balance) VALUES($1,3000000)',[player]);} finally {await pool.end();}
cookie='chicken_session='+token;
a=await req('/api/pilot-chicken');assert.equal(a.status,401);
a=await req('/api/pilot-chicken',{kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false});assert.equal(a.status,401);
a=await req('/api/account',{action:'register',username:user,password});assert.equal(a.status,200);cookie=a.cookie;
a=await req('/api/pilot-chicken');assert.equal(a.data.balance,30000);
a=await req('/api/pilot-chicken',{kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false});assert.equal(a.data.balance,29500);
a=await req('/api/skyjet');assert.equal(a.data.balance,29500);assert.ok(Number.isFinite(a.data.serverTime));assert.ok(Array.isArray(a.data.rounds));assert.ok(a.data.rounds.some(r=>r.id===a.data.usedRoundId));assert.ok(a.data.rounds.some(r=>r.start<=a.data.serverTime&&a.data.serverTime<r.end));
let b=await req('/api/account',{action:'login',username:user,password},'');assert.equal(b.status,200);let other=b.cookie;
a=await req('/api/pilot-chicken',undefined,other);assert.equal(a.data.balance,29500);assert.equal(a.data.phase,'playing');
a=await req('/api/pilot-chicken',{kind:'cash',id:randomUUID()},other);assert.equal(a.data.balance,30000);
a=await req('/api/skyjet',undefined,cookie);assert.equal(a.data.balance,30000);
a=await req('/api/account',{action:'login',username:user,password:'incorrectpassword'},'');assert.equal(a.status,401);
const csrf=await fetch(base+'/api/account',{method:'POST',headers:{'content-type':'application/json',origin:'https://evil.example'},body:JSON.stringify({action:'logout'})});assert.equal(csrf.status,403);
a=await req('/api/account',{action:'logout'},other);assert.equal(a.status,200);a=await req('/api/account',undefined,other);assert.equal(a.data.username,null);a=await req('/api/skyjet',undefined,other);assert.equal(a.status,401);
});

test('new accounts get 100000 F once, existing balances are unchanged',{skip:!process.env.TEST_APP_URL||!process.env.TEST_DATABASE_URL},async()=>{
 const base=process.env.TEST_APP_URL,pool=new Pool({connectionString:process.env.TEST_DATABASE_URL}),username='n'+randomUUID().replaceAll('-','').slice(0,15),password='password_test123';
 const post=async body=>{const r=await fetch(base+'/api/account',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify(body)});return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 try{
  const r=await post({action:'register',username,password});assert.equal(r.status,200);
  const get=async path=>{const res=await fetch(base+path,{headers:{cookie:r.cookie}});assert.equal(res.status,200);return res.json()};
  assert.equal((await get('/api/pilot-chicken')).balance,100000);assert.equal((await get('/api/skyjet')).balance,100000);
  const id=(await pool.query('SELECT player_id FROM demo_accounts WHERE username=$1',[username])).rows[0].player_id;
  await pool.query('UPDATE demo_shared_wallets SET balance=432100 WHERE player_id=$1',[id]);
  const login=await post({action:'login',username,password});assert.equal(login.status,200);
  const response=await fetch(base+'/api/pilot-chicken',{headers:{cookie:login.cookie}});assert.equal((await response.json()).balance,4321);
  const events=await pool.query("SELECT amount::text FROM demo_wallet_events WHERE player_id=$1 AND kind='initial'",[id]);assert.deepEqual(events.rows.map(x=>x.amount),['10000000']);
 }finally{await pool.end();}
});

test('existing account without a wallet keeps the original default',{skip:!process.env.TEST_APP_URL||!process.env.TEST_DATABASE_URL},async()=>{
 const db=new Pool({connectionString:process.env.TEST_DATABASE_URL}),player=randomUUID(),token=randomBytes(32).toString('hex'),hash=createHash('sha256').update(token).digest('hex'),name='e'+randomUUID().replaceAll('-','').slice(0,15);
 try{await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,$2,'s','h')",[player,name]);await db.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2)',[hash,player]);const r=await fetch(process.env.TEST_APP_URL+'/api/pilot-chicken',{headers:{cookie:'chicken_session='+token}});assert.equal(r.status,200);assert.equal((await r.json()).balance,30000);}finally{await db.end();}
});
