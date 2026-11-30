/* eslint-disable @typescript-eslint/no-require-imports, @next/next/no-assign-module-variable */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');

function load(file, imports, globals = {}) {
  const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', file), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${js}\n})`, { URL, console, ...globals })(name => {
    if (!(name in imports)) throw Error(`Unexpected import ${name}`);
    return imports[name];
  }, module, module.exports);
  return module.exports;
}
function response(status, data) { return { ok: status >= 200 && status < 300, status, json: async () => data }; }

test('requêtes HTTPS authentifiées et rejeu du même identifiant après coupure', async () => {
  const calls=[];
  const fetch=async (url, options) => { calls.push({url,options}); if(calls.length===1) throw Error('connexion'); return response(200,{ok:true}); };
  const api=load('lib/remote.ts', {'expo-crypto':{randomUUID:()=> 'same-id'}, './api':{API_URL:'https://skyjet.test'}}, {fetch});
  await api.remote('/api/skyjet',{id:api.actionId(),kind:'cash',slot:0});
  assert.equal(calls.length,2); assert.equal(calls[0].options.body,calls[1].options.body);
  assert.equal(calls[0].options.headers.Origin,'https://skyjet.test'); assert.equal(calls[0].options.credentials,'include');
  const insecure=load('lib/remote.ts', {'expo-crypto':{}, './api':{API_URL:'http://skyjet.test'}}, {fetch});
  await assert.rejects(insecure.remote('/api/account'),e=>e.code==='HTTPS_REQUIRED');
});

test('401 est distinct et la réponse serveur refusée ne devient pas un succès', async () => {
 const api=load('lib/remote.ts', {'expo-crypto':{}, './api':{API_URL:'https://skyjet.test'}}, {fetch:async()=>response(401,{error:'AUTH_REQUIRED'})});
 await assert.rejects(api.remote('/api/skyjet'),e=>e.code==='AUTH_REQUIRED');
});

test('mise en centimes, manche attendue et protection contre une ancienne réponse', async () => {
 let state={syncReady:true,actionPending:false,phase:'FLYING',roundId:12,autoCash:true,autoTarget:2,balance:1000,usedSlots:[],bets:[{status:'empty',amount:200,lastAmount:0},{status:'empty',amount:200,lastAmount:0}],notify:()=>{}};
 const store={getState:()=>state,setState:patch=>{state={...state,...(typeof patch==='function'?patch(state):patch)};}};
 let resolvePost, resolveGet, sent;
 const remote=async (path,body)=>{if(body){sent=body;return await new Promise(resolve=>{resolvePost=resolve;});}return await new Promise(resolve=>{resolveGet=resolve;});};
 class RemoteError extends Error {}
 const sky=load('lib/sky.ts', {'expo-router':{router:{push(){}}}, '../store/game':{useGame:store}, './remote':{remote,actionId:()=> 'operation-id',message:()=>'',RemoteError}});
 const stale=sky.refreshSky();
 const action=sky.skyAction([{kind:'place',slot:0,amount:200}]);
 assert.equal(sent.amount,20000); assert.equal(sent.expectedRoundId,13); assert.equal(sent.autoTarget,2);
 resolveGet({serverTime:100,rounds:[],balance:1000,bets:[],usedSlots:[],usedRoundId:12});await stale;
 resolvePost({balance:800,bets:[{slot:0,amount:200,roundId:13,status:'queued'}],usedSlots:[],usedRoundId:12});await action;
 assert.equal(state.balance,800);assert.equal(state.bets[0].status,'queued');
 const staleAccount=sky.skyAction([{kind:'cancel',slot:0}]);sky.invalidateSky();
 resolvePost({balance:1000,bets:[],usedSlots:[],usedRoundId:12});await staleAccount;
 assert.equal(state.balance,800);
});

test('intégration locale : compte, portefeuille partagé, SkyJet, Chicken et déconnexion', {skip: !process.env.TEST_APP_URL}, async () => {
 const base=process.env.TEST_APP_URL; let cookie='';
 // Simulates the native cookie jar while forwarding to a disposable HTTP server.
 const fetchProxy=async (url, options={})=>{
  const headers={...(options.headers||{})}; if(headers.Origin)headers.Origin=base;if(cookie)headers.cookie=cookie;
  const r=await fetch(base+new URL(url).pathname,{...options,headers});const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return r;
 };
 const apiImport={'./api':{API_URL:'https://test.invalid'}};
 const account=load('lib/account.ts',apiImport,{fetch:fetchProxy});
 const remoteModule=load('lib/remote.ts',{'expo-crypto':{randomUUID:require('node:crypto').randomUUID},...apiImport},{fetch:fetchProxy});
 const name='m'+require('node:crypto').randomUUID().replaceAll('-','').slice(0,15);
 await account.changeAccount('register',name,'password_test123');assert.equal(await account.currentAccount(),name);
 const first=await remoteModule.remote('/api/skyjet');assert.equal(first.balance,100000);
 const current=first.rounds.find(r=>r.start<=first.serverTime&&first.serverTime<r.end);
 const round=first.serverTime<current.flightStart?current.id:current.id+1;
 const bet=await remoteModule.remote('/api/skyjet',{id:remoteModule.actionId(),kind:'place',slot:0,amount:20000,autoTarget:null,expectedRoundId:round});assert.equal(bet.balance,99800);
 const chicken=await remoteModule.remote('/api/pilot-chicken');assert.equal(chicken.balance,99800);
 const started=await remoteModule.remote('/api/pilot-chicken',{id:remoteModule.actionId(),kind:'start',amount:500,difficulty:'Easy',free:false});assert.equal(started.phase,'playing');assert.equal(started.balance,99300);
 const paid=await remoteModule.remote('/api/pilot-chicken',{id:remoteModule.actionId(),kind:'cash'});assert.equal(paid.balance,99800);
 const sky=await remoteModule.remote('/api/skyjet');assert.equal(sky.balance,99800);
 await account.changeAccount('logout');assert.equal(await account.currentAccount(),null);await assert.rejects(remoteModule.remote('/api/pilot-chicken'),e=>e.code==='AUTH_REQUIRED');
});
