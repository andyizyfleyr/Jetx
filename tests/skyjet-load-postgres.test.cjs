/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic load against a disposable PostgreSQL database only; never production.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID,randomBytes}=require('node:crypto'),{Pool}=require('pg'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),url=process.env.TEST_DATABASE_URL;
test('many concurrent SkyJet bets settle once and failed transactions roll back',{skip:!url,timeout:30000},async(t)=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skyjet-load-'));
 for(const name of ['transactions','wallet','skyjet']){
  const src=fs.readFileSync(path.join(root,'lib/treasury',name+'.ts'),'utf8').replace("import 'server-only';",'');
  let out=ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
  for(const dep of ['transactions','wallet'])out=out.replace(`require("./${dep}")`,`require("./${dep}.cjs")`);
  fs.writeFileSync(path.join(dir,name+'.cjs'),out);
 }
 const {withPlayerTreasuryTransaction}=require(path.join(dir,'transactions.cjs')),{skyAction,skySnapshot}=require(path.join(dir,'skyjet.cjs'));
 const schema='load_'+randomBytes(8).toString('hex'),admin=new Pool({connectionString:url});let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:20});
  for(const m of ['001_fictitious_treasury.sql','002_fictitious_wallet.sql','004_fictitious_skyjet.sql','005_shared_wallet.sql','007_remove_house_bank.sql','011_skyjet_due_indexes.sql'])await pool.query(fs.readFileSync(path.join(root,'db/migrations',m),'utf8'));
  const tx=(player,f)=>withPlayerTreasuryTransaction(pool,async()=>player,f),now=Date.now(),round={id:25,start:now,flightStart:now+5000,crashAt:now+30000,end:now+33000,crash:4,mode:'normal'};
  const players=Array.from({length:40},()=>({player:randomUUID(),id:randomUUID()}));
  const op={kind:'place',slot:0,amount:20000,autoTarget:1.1,expectedRoundId:25};
  const measurements=[];const started=performance.now();
  const place=async p=>{const a=performance.now();const result=await tx(p.player,c=>skyAction(c,p.player,p.id,op,round,now));measurements.push(performance.now()-a);return result;};
  // Simulates a retried request racing the original; both must be identical.
  const responses=await Promise.all([...players.map(place),place(players[0])]);
  assert.deepEqual(responses[0],responses.at(-1));assert.ok(responses.every(x=>x.balance===29800));
  // Simulate a dropped connection / failure inside a transaction before commit.
  const failed=randomUUID();await assert.rejects(tx(failed,async c=>{await skyAction(c,failed,randomUUID(),op,round,now);throw Error('connection lost');}),/connection lost/);
  assert.equal((await pool.query('SELECT count(*)::int n FROM demo_wagers WHERE player_id=$1',[failed])).rows[0].n,0);
  const after=round.flightStart+Math.log(1.1)/.00006+1;
  const snapshots=await Promise.all(players.map(p=>tx(p.player,c=>skySnapshot(c,p.player,after,round))));
  assert.ok(snapshots.every(x=>x.balance===30020&&x.bets.length===0));
  const checks=await pool.query("SELECT count(*)::int n, count(DISTINCT bet_id)::int distinct_bets FROM demo_wallet_events WHERE kind='payout'");
  assert.deepEqual(checks.rows[0],{n:40,distinct_bets:40});
  measurements.sort((a,b)=>a-b);t.diagnostic(`40 joueurs, 41 mises simultanées (dont une répétée), 40 relevés : ${Math.round(performance.now()-started)} ms ; latence mise p50 ${Math.round(measurements[20])} ms, p95 ${Math.round(measurements[38])} ms (PostgreSQL local uniquement).`);
 }finally{if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();fs.rmSync(dir,{recursive:true,force:true});}
});
