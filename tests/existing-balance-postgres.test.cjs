/* eslint-disable @typescript-eslint/no-require-imports */
// Uses an isolated schema in a disposable PostgreSQL database only.
const {test}=require('node:test'),assert=require('node:assert/strict'),{Pool}=require('pg'),{randomUUID,randomBytes}=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),Module=require('node:module');
const file=path.resolve(__dirname,'../lib/treasury/migrations.ts'),m=new Module(file);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(ts.transpile(fs.readFileSync(file,'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}),file);
test('one-time adjustment preserves non-account wallets and records positive and negative changes',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const admin=new Pool({connectionString:process.env.TEST_DATABASE_URL}),schema='adjust_'+randomBytes(8).toString('hex');let db;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);db=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
  for(const migration of m.exports.migrations.filter(x=>x.version<=12)){const c=await db.connect();try{await c.query('BEGIN');await c.query(migration.sql);await c.query('COMMIT')}finally{c.release()}}
  const [low,high,none,unregistered]=Array.from({length:4},()=>randomUUID());
  for(const [i,id] of [low,high,none].entries())await db.query("INSERT INTO demo_accounts(player_id,username,password_salt,password_hash) VALUES($1,$2,'s','h')",[id,'user'+i]);
  await db.query('INSERT INTO demo_shared_wallets(player_id,balance) VALUES($1,3000000),($2,25000000),($3,123)',[low,high,unregistered]);
  const c=await db.connect();try{await c.query('BEGIN');await c.query(m.exports.migrations.find(x=>x.version===13).sql);await c.query('COMMIT')}finally{c.release()}
  for(const id of [low,high,none])assert.equal((await db.query('SELECT balance::text FROM demo_shared_wallets WHERE player_id=$1',[id])).rows[0].balance,'10000000');
  assert.equal((await db.query('SELECT balance::text FROM demo_shared_wallets WHERE player_id=$1',[unregistered])).rows[0].balance,'123');
  const events=await db.query('SELECT player_id,kind,amount::text,balance_after::text FROM demo_wallet_events');const amounts=Object.fromEntries(events.rows.map(x=>[x.player_id,x.amount]));assert.equal(amounts[low],'7000000');assert.equal(amounts[high],'-15000000');assert.equal(amounts[none],'10000000');assert.equal(events.rows.length,3);assert.ok(events.rows.every(x=>x.kind==='adjustment'&&x.balance_after==='10000000'));
 }finally{if(db)await db.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();}
});
