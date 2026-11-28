/* eslint-disable @typescript-eslint/no-require-imports */
// Only use a disposable PostgreSQL test database.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {randomUUID,randomBytes}=require('node:crypto');const {Pool}=require('pg');const ts=require('typescript');const root=path.resolve(__dirname,'..');
test('SkyJet accepts and pays without house limits and preserves next round bets', {skip:!process.env.TEST_DATABASE_URL},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sky-risk-'));
 for(const name of ['transactions','wallet','skyjet']){
  const src=fs.readFileSync(path.join(root,'lib/treasury',name+'.ts'),'utf8').replace("import 'server-only';",'');
  let out=ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
  for(const dep of ['risk','transactions','wallet','skyjetRisk'])out=out.replace(`require("./${dep}")`,`require("./${dep}.cjs")`);
  fs.writeFileSync(path.join(dir,name+'.cjs'),out);
 }
 const {withTreasuryTransaction}=require(path.join(dir,'transactions.cjs'));const {skyAction,skySnapshot}=require(path.join(dir,'skyjet.cjs'));
 const schema='skytest_'+randomBytes(8).toString('hex'),admin=new Pool({connectionString:process.env.TEST_DATABASE_URL});let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
  for(const f of ['001_fictitious_treasury.sql','002_fictitious_wallet.sql','004_fictitious_skyjet.sql','005_shared_wallet.sql','007_remove_house_bank.sql','011_skyjet_due_indexes.sql'])await pool.query(fs.readFileSync(path.join(root,'db/migrations',f),'utf8'));
  const tx=fn=>withTreasuryTransaction(pool,fn);
  await pool.query('UPDATE demo_treasury SET equity=0 WHERE id=1');
  const now=Date.now(),round={id:42,start:now,flightStart:now+5000,crashAt:now+30000,end:now+33000,crash:4,mode:'normal'},player=randomUUID();
  // Two automatic payouts for one player preserve individual ledger balances.
  const dual=randomUUID();
  for(const slot of [0,1])await tx(t=>skyAction(t,dual,randomUUID(),{kind:'place',slot,amount:20000,autoTarget:1.1},round,now));
  const dualDue=round.flightStart+Math.log(1.1)/.00006+1;
  await assert.rejects(tx(async t=>{await skySnapshot(t,dual,dualDue,round);throw Error('interrupted before commit');}),/interrupted before commit/);
  const rolledBack=await pool.query("SELECT status FROM demo_skyjet_bets WHERE player_id=$1",[dual]);assert.ok(rolledBack.rows.every(r=>r.status==='open'));
  const beforeRetry=await pool.query('SELECT balance FROM demo_shared_wallets WHERE player_id=$1',[dual]);assert.equal(beforeRetry.rows[0].balance,'2960000');
  const dualDone=await tx(t=>skySnapshot(t,dual,round.flightStart+Math.log(1.1)/.00006+1,round));
  assert.equal(dualDone.balance,30040);assert.equal(dualDone.bets.length,0);
  const dualEvents=await pool.query("SELECT balance_after::bigint AS balance FROM demo_wallet_events WHERE player_id=$1 AND kind='payout' ORDER BY balance_after",[dual]);
  assert.deepEqual(dualEvents.rows.map(x=>x.balance),['2982000','3004000']);
  // A manually placed bet remains cashable in flight and reports the real payout.
  const manual=randomUUID();
  const queuedManual=await tx(t=>skyAction(t,manual,randomUUID(),{kind:'place',slot:0,amount:20000,autoTarget:null,expectedRoundId:42},round,now));
  assert.equal(queuedManual.bets[0].status,'queued');
  const activeManual=await tx(t=>skySnapshot(t,manual,now+6000,round));
  assert.equal(activeManual.bets[0].status,'active');
  const cashId=randomUUID();
  const cashed=await tx(t=>skyAction(t,manual,cashId,{kind:'cash',slot:0},round,now+6000));
  assert.equal(cashed.bets.length,0);assert.deepEqual(cashed.usedSlots,[0]);
  assert.deepEqual(cashed.results,[{slot:0,roundId:42,type:'won',amount:212.36}]);
  assert.equal(cashed.balance,30012.36);
  const repeat=await tx(t=>skyAction(t,manual,cashId,{kind:'cash',slot:0},round,now+6000));assert.equal(repeat.balance,cashed.balance);
  assert.deepEqual((await tx(t=>skySnapshot(t,manual,now+6500,round))).results,cashed.results);
  // A disconnected player's auto wager settles exactly once, only once due.
  const disconnected=randomUUID();
  await tx(t=>skyAction(t,disconnected,randomUUID(),{kind:'place',slot:1,amount:20000,autoTarget:1.1},round,now));
  const autoDue=round.flightStart+Math.log(1.1)/.00006;
  await tx(t=>skySnapshot(t,manual,autoDue-1,round));
  let open=await pool.query("SELECT status FROM demo_skyjet_bets WHERE player_id=$1",[disconnected]);assert.equal(open.rows[0].status,'open');
  await tx(t=>skySnapshot(t,manual,autoDue+1,round));
  const credited=await tx(t=>skySnapshot(t,disconnected,autoDue+2,round));assert.equal(credited.balance,30020);assert.equal(credited.bets.length,0);
  const events=await pool.query("SELECT count(*)::int AS count FROM demo_wallet_events WHERE player_id=$1 AND kind='payout'",[disconnected]);assert.equal(events.rows[0].count,1);
  const placed=await tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:0,amount:20000,autoTarget:1.1},round,now));assert.equal(placed.balance,29800);
  const reserved=await pool.query('SELECT 1 FROM demo_risk_reservations WHERE player_id=$1',[player]);assert.equal(reserved.rows.length,0);
  const settled=await tx(t=>skySnapshot(t,player,now+7000));assert.equal(settled.bets.length,0);assert.equal(settled.balance,30020);
  // A free slot may reserve and cancel a next-round bet during the current flight.
  const next={id:43,start:now+33000,flightStart:now+38000,crashAt:now+60000,end:now+63000,crash:4,mode:'normal'};
  // A click intended for the current round must not silently move to the next one.
  await assert.rejects(tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:1,amount:20000,autoTarget:null,expectedRoundId:42},round,now+7000,next)),/INVALID_ROUND/);
  assert.equal((await tx(t=>skySnapshot(t,player,now+7000,round))).balance,30020);
  const future=await tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:1,amount:20000,autoTarget:1.1},round,now+7000,next));
  assert.equal(future.bets[0].roundId,43);assert.equal(future.bets[0].status,'queued');assert.deepEqual(future.usedSlots,[0]);assert.equal(future.balance,29820);
  await assert.rejects(tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:0,amount:20000,autoTarget:1.1},round,now+7000,next)),/GAME_IN_PROGRESS/);
  const cancel=await tx(t=>skyAction(t,player,randomUUID(),{kind:'cancel',slot:1},round,now+8000,next));assert.equal(cancel.balance,30020);assert.equal(cancel.bets.length,0);
  const again=await tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:1,amount:20000,autoTarget:1.1},round,now+8000,next));assert.equal(again.bets[0].roundId,43);
  const flying=await tx(t=>skySnapshot(t,player,now+39000,next));assert.equal(flying.bets[0].status,'active');
  const done=await tx(t=>skySnapshot(t,player,now+41000,next));assert.equal(done.bets.length,0);assert.equal(done.balance,30040);
  const high={...round,id:44,start:now+70000,flightStart:now+75000,crashAt:now+150000,end:now+153000,crash:90};
  await tx(t=>skyAction(t,player,randomUUID(),{kind:'place',slot:0,amount:1000000,autoTarget:10},high,high.start));
  const large=await tx(t=>skySnapshot(t,player,high.flightStart+40000,high));
  assert.equal(large.balance,120040);assert.equal(large.bets.length,0);
  // Wagers accepted before the change keep their promised automatic cap.
  const {openWager}=require(path.join(dir,'wallet.cjs'));const old=randomUUID();
  const legacy={...round,id:45,start:now+160000,flightStart:now+165000,crashAt:now+200000,end:now+203000,crash:9};
  await tx(async t=>{await openWager(t,{playerId:player,game:'skyjet',betId:old,operationId:randomUUID(),stake:20000n,fundedStake:20000n});await t.query("INSERT INTO demo_risk_reservations(bet_id,player_id,game,risk,status) VALUES($1,$2,'skyjet',10000,'open')",[old,player]);await t.query("INSERT INTO demo_skyjet_bets(bet_id,player_id,slot,round_id,flight_start,crash_at,crash,cap_payout,status) VALUES($1,$2,0,$3,$4,$5,9,30000,'open')",[old,player,legacy.id,legacy.flightStart,legacy.crashAt]);});
  const oldResult=await tx(t=>skySnapshot(t,player,legacy.flightStart+10000,legacy));assert.equal(oldResult.balance,120140);assert.equal(oldResult.bets.length,0);
  const oldRisk=await pool.query('SELECT status FROM demo_risk_reservations WHERE bet_id=$1',[old]);assert.equal(oldRisk.rows[0].status,'settled');
 }finally{if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();fs.rmSync(dir,{recursive:true,force:true});}
});
