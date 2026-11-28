/* eslint-disable @typescript-eslint/no-require-imports */
// Only against a disposable app and database.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('concurrent Chicken actions on one account remain idempotent across sessions',{skip:!process.env.TEST_APP_URL},async()=>{
 const base=process.env.TEST_APP_URL,user='t'+randomUUID().replaceAll('-','').slice(0,16),password='motdepasse_test123';
 async function req(path,body,cookie){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'content-type':'application/json',origin:base}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],timing:r.headers.get('server-timing')};}
 const first=await req('/api/account',{action:'register',username:user,password});assert.equal(first.status,200);
 const second=await req('/api/account',{action:'login',username:user,password});assert.equal(second.status,200);
 const cookies=[first.cookie,second.cookie],start={kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false};
 const starts=await Promise.all(Array.from({length:20},(_,i)=>req('/api/pilot-chicken',start,cookies[i%2])));
 assert.ok(starts.every(r=>r.status===200&&r.data.balance===29500&&r.data.phase==='playing'));for(const r of starts)assert.deepEqual(r.data,starts[0].data);
 const cash={kind:'cash',id:randomUUID()};const cashes=await Promise.all(Array.from({length:20},(_,i)=>req('/api/pilot-chicken',cash,cookies[i%2])));
 assert.ok(cashes.every(r=>r.status===200&&r.data.balance===30000&&r.data.phase==='won'));for(const r of cashes)assert.deepEqual(r.data,cashes[0].data);
 const balance=await req('/api/skyjet',undefined,cookies[0]);assert.equal(balance.status,200);assert.equal(balance.data.balance,30000);assert.match(balance.timing,/app;dur=[\d.]+, acquisition;dur=[\d.]+/);assert.match(cashes[0].timing,/app;dur=[\d.]+, acquisition;dur=[\d.]+/);
 const competing=await Promise.all(cookies.map(cookie=>req('/api/pilot-chicken',{...start,id:randomUUID()},cookie)));
 assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);assert.equal((await req('/api/skyjet',undefined,cookies[1])).data.balance,29500);
});
