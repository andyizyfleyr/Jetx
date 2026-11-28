/* eslint-disable @typescript-eslint/no-require-imports */
// Real PostgreSQL, disposable database: disconnected players, try-locks and payout integrity.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID,randomBytes}=require('node:crypto'),{Pool}=require('pg'),ts=require('typescript');
const url=process.env.TEST_DATABASE_URL,root=path.resolve(__dirname,'..');
test('locked and disconnected players settle safely in bounded batches',{skip:!url,timeout:30000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sky-contention-'));
 for(const name of ['transactions','wallet','skyjet']){
  const src=fs.readFileSync(path.join(root,'lib/treasury',name+'.ts'),'utf8').replace("import 'server-only';",'');let out=ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
  for(const dep of ['transactions','wallet'])out=out.replace(`require("./${dep}")`,`require("./${dep}.cjs")`);fs.writeFileSync(path.join(dir,name+'.cjs'),out);
 }
 const {withPlayerTreasuryTransaction}=require(path.join(dir,'transactions.cjs')),{skyAction,skySnapshot}=require(path.join(dir,'skyjet.cjs'));
 const schema='contention_'+randomBytes(8).toString('hex'),admin=new Pool({connectionString:url});let pool,release=()=>{},heldTask;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:12});
  for(const m of ['001_fictitious_treasury.sql','002_fictitious_wallet.sql','004_fictitious_skyjet.sql','005_shared_wallet.sql','007_remove_house_bank.sql','011_skyjet_due_indexes.sql'])await pool.query(fs.readFileSync(path.join(root,'db/migrations',m),'utf8'));
  const now=Date.now(),round={id:77,start:now,flightStart:now+5000,crashAt:now+30000,end:now+33000,crash:4,mode:'normal'};
  const tx=(p,f)=>withPlayerTreasuryTransaction(pool,async()=>p,f),players=Array.from({length:70},()=>randomUUID()),observer=randomUUID();
  await Promise.all(players.map(p=>tx(p,c=>skyAction(c,p,randomUUID(),{kind:'place',slot:0,amount:20000,autoTarget:1.1},round,now))));
  let ready;const entered=new Promise(r=>ready=r),gate=new Promise(r=>release=r);
  heldTask=tx(players[0],async()=>{ready();await gate;});await entered;
  const due=round.flightStart+Math.log(1.1)/.00006+1;
  await tx(observer,c=>skySnapshot(c,observer,due,round));
  assert.equal((await pool.query("SELECT status FROM demo_skyjet_bets WHERE player_id=$1",[players[0]])).rows[0].status,'open','busy player must not be settled without their lock');
  const first=(await pool.query("SELECT count(*)::int n FROM demo_skyjet_bets WHERE status='settled'")).rows[0].n;assert.ok(first>0&&first<=32);
  release();await heldTask;
  // Continue servicing disconnected players even though they do not refresh.
  for(let i=0;i<4;i++)await tx(observer,c=>skySnapshot(c,observer,due,round));
  const remaining=await pool.query("SELECT count(*)::int n FROM demo_skyjet_bets WHERE status='open'");assert.equal(remaining.rows[0].n,0);
  const events=await pool.query("SELECT count(*)::int n,count(DISTINCT bet_id)::int distinct_bets FROM demo_wallet_events WHERE kind='payout'");assert.deepEqual(events.rows[0],{n:70,distinct_bets:70});
  const wallets=await pool.query('SELECT count(*)::int n FROM demo_shared_wallets WHERE player_id=ANY($1::uuid[]) AND balance<>3002000',[players]);assert.equal(wallets.rows[0].n,0);
 }finally{release();if(heldTask)await Promise.allSettled([heldTask]);if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();fs.rmSync(dir,{recursive:true,force:true});}
});
