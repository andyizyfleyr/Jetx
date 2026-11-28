/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic traffic for local disposable environments only, never production.
const {Pool}=require('pg'),{randomUUID,randomBytes,createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const base=process.env.TEST_APP_URL,dburl=process.env.TEST_DATABASE_URL;
if(process.env.ALLOW_DISPOSABLE_LOAD_TEST!=='1'||!base||!dburl||!['localhost','127.0.0.1'].includes(new URL(base).hostname)||!['localhost','127.0.0.1'].includes(new URL(dburl).hostname))throw Error('Requires ALLOW_DISPOSABLE_LOAD_TEST=1 and local TEST_APP_URL / TEST_DATABASE_URL on a disposable database');
const pool=new Pool({connectionString:dburl,max:5}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const players=Array.from({length:500},(_,i)=>({player:randomUUID(),token:randomBytes(32).toString('hex'),username:'z'+Date.now().toString(36)+i.toString(36)}));
async function request(p,path,body){const start=performance.now();try{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie:'chicken_session='+p.token,...(body?{'content-type':'application/json',origin:base}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json(),ms:performance.now()-start};}catch(e){return {status:'network',data:{error:String(e)},ms:performance.now()-start};}}
function summary(items){if(!items.length)return {};const arr=items.map(x=>x.ms).sort((a,b)=>a-b),codes={};for(const x of items){const key=x.status===200?'200':`${x.status}:${x.data?.error||'unknown'}`;codes[key]=(codes[key]||0)+1;}return {count:items.length,codes,p50_ms:Math.round(arr[Math.floor((arr.length-1)*.5)]),p95_ms:Math.round(arr[Math.floor((arr.length-1)*.95)]),p99_ms:Math.round(arr[Math.floor((arr.length-1)*.99)])};}
(async()=>{try{
 assert.equal((await fetch(base+'/api/account')).status,200);
 for(const p of players){await pool.query('INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,$2,$3,$4)',[p.player,p.username,'test','test']);await pool.query('INSERT INTO demo_sessions(token_hash,player_id) VALUES($1,$2)',[createHash('sha256').update(p.token).digest('hex'),p.player]);}
 const duration=Number(process.env.LOAD_SECONDS||60)*1000;
 for(const count of [100,250,500]){
  const selected=players.slice(0,count),sky=selected.slice(0,count/2),chicken=selected.slice(count/2);const timings={sky:[],chicken:[],skyActions:[],chickenActions:[]};let cycles=0;
  const until=Date.now()+duration;
  while(Date.now()<until){const begin=Date.now();cycles++;
   const [s,c]=await Promise.all([Promise.all(sky.map(p=>request(p,'/api/skyjet'))),Promise.all(chicken.map(p=>request(p,'/api/pilot-chicken')))]);timings.sky.push(...s);timings.chicken.push(...c);
   const [a,b]=await Promise.all([
    Promise.all(sky.map((p,i)=>{const data=s[i].data,round=data.rounds?.find(r=>r.start<=data.serverTime&&data.serverTime<r.end);if(s[i].status!==200||!round||data.bets?.length)return null;if(data.serverTime>=round.flightStart&&data.serverTime<round.crashAt&&data.usedRoundId===round.id&&data.usedSlots?.includes(0))return null;return request(p,'/api/skyjet',{kind:'place',id:randomUUID(),slot:0,amount:20000,autoTarget:1.01,expectedRoundId:data.serverTime<round.flightStart?round.id:round.id+1});})),
    Promise.all(chicken.map((p,i)=>{if(c[i].status!==200)return null;const d=c[i].data;return request(p,'/api/pilot-chicken',d.phase==='playing'?{kind:d.step>0?'cash':'next',id:randomUUID()}:{kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false});}))
   ]);
   timings.skyActions.push(...a.filter(Boolean));timings.chickenActions.push(...b.filter(Boolean));
   await sleep(Math.max(0,3000-(Date.now()-begin)));
  }
  const ids=selected.map(p=>p.player);const w=await pool.query(`SELECT count(*)::int n,count(*) FILTER(WHERE sw.balance<>3000000+COALESCE(ev.total,0))::int invalid FROM demo_shared_wallets sw LEFT JOIN (SELECT player_id,sum(amount) total FROM demo_wallet_events WHERE kind IN ('stake','payout','refund') GROUP BY player_id) ev ON ev.player_id=sw.player_id WHERE sw.player_id=ANY($1::uuid[])`,[ids]);
  const dup=await pool.query("SELECT count(*)::int n FROM (SELECT bet_id FROM demo_wallet_events WHERE player_id=ANY($1::uuid[]) AND kind IN ('payout','refund') GROUP BY bet_id HAVING count(*)>1) q",[ids]);
  console.log(JSON.stringify({players:count,sky:sky.length,chicken:chicken.length,seconds:duration/1000,cycles,results:Object.fromEntries(Object.entries(timings).map(([k,v])=>[k,summary(v)])),wallets:w.rows[0],duplicateSettlements:dup.rows[0].n}));
  assert.equal(w.rows[0].invalid,0);assert.equal(dup.rows[0].n,0);
 }
 }finally{await pool.end()}})().catch(e=>{console.error(e);process.exitCode=1});
