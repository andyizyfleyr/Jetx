#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// Standalone Node.js load generator. No database credentials or dependencies.
const {randomBytes,randomUUID}=require('node:crypto');
const {writeFile}=require('node:fs/promises');
const {performance}=require('node:perf_hooks');

const HELP=`Test de charge SkyJet + Pilot Chicken (Node.js 20+)

ATTENTION : crée des comptes et des mises fictives sur le site ciblé.
Les comptes et données de jeu restent en base après le test. Cela peut ralentir
les joueurs et consommer les ressources Vercel/Neon. Préférez un site isolé.

node test-charge.cjs --url https://skyjet-six.vercel.app --paliers 10,25,50,100,250,500,1000 --duree 60 --confirmer

--url        Adresse du site (HTTPS ; HTTP accepté uniquement pour localhost)
--paliers    Joueurs simultanés, en ordre croissant (défaut : 10,25,50,100)
--duree      Secondes par palier (défaut : 60, minimum : 3, maximum : 600)
--confirmer  Obligatoire : confirme les risques et la création de comptes
--aide       Affiche cette aide
Arrêt manuel : Ctrl+C. Un rapport JSON sans mot de passe ni cookie est créé.
`;
function argumentsOf(argv){const result={};for(let i=0;i<argv.length;i++){const name=argv[i];if(name==='--aide'||name==='--confirmer'){result[name]=true;continue;}if(!['--url','--paliers','--duree'].includes(name)||!argv[i+1]||argv[i+1].startsWith('--'))throw Error(`Argument invalide : ${name}`);result[name]=argv[++i];}return result;}
function options(argv){const a=argumentsOf(argv);if(a['--aide'])return {help:true};if(!a['--confirmer']||!a['--url'])throw Error('Il faut --url et --confirmer.');const url=new URL(a['--url']);if(url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Indique uniquement l’adresse du site, sans chemin ni identifiant.');if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('HTTPS obligatoire, sauf pour localhost.');const stages=(a['--paliers']||'10,25,50,100').split(',').map(Number);if(!stages.length||stages.some((n,i)=>!Number.isInteger(n)||n<1||n>1000||(i&&n<=stages[i-1])))throw Error('Paliers croissants de 1 à 1000 uniquement.');const seconds=Number(a['--duree']||60);if(!Number.isInteger(seconds)||seconds<3||seconds>600)throw Error('Durée : 3 à 600 secondes.');return {base:url.origin,stages,seconds};}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function summarize(group){const times=group.map(x=>x.ms).sort((a,b)=>a-b),statuses={};for(const x of group)statuses[x.code]=(statuses[x.code]||0)+1;const percentile=p=>times.length?Math.round(times[Math.floor((times.length-1)*p)]):null;return {requetes:group.length,codes:statuses,p50_ms:percentile(.5),p95_ms:percentile(.95),p99_ms:percentile(.99)};}
async function main(){
 const opt=options(process.argv.slice(2));if(opt.help){console.log(HELP);return;}
 const id=randomBytes(6).toString('hex'),prefix='lt'+id,filename=`rapport-charge-${id}.json`,started=new Date().toISOString(),controller=new AbortController();
 let stopping=false,reason='',stageMetrics=null;const rolling=[],players=[],tasks=[],stages=[];let attempted=0,created=0,uncertain=0;
 function stop(message){if(stopping)return;stopping=true;reason=message;console.error(`\nARRÊT : ${message}`);controller.abort();}
 process.on('SIGINT',()=>stop('interruption manuelle'));
 async function call(path,body,cookie,category){
  const t=performance.now(),requestController=new AbortController(),timeout=setTimeout(()=>requestController.abort(),12000);
  const cancel=()=>requestController.abort();controller.signal.addEventListener('abort',cancel,{once:true});if(controller.signal.aborted)cancel();
  let status='réseau',data={},setCookie='';
  try{
   const response=await fetch(opt.base+path,{method:body?'POST':'GET',redirect:'error',headers:{...(body?{'content-type':'application/json',origin:opt.base}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:requestController.signal});
   status=response.status;setCookie=response.headers.get('set-cookie')||'';try{data=await response.json();}catch{data={error:'réponse non JSON'};}
  }catch{status=requestController.signal.aborted&&!controller.signal.aborted?'délai dépassé':controller.signal.aborted?'interrompu':'réseau';}
  finally{clearTimeout(timeout);controller.signal.removeEventListener('abort',cancel);}
  if(status===200&&data.error==='réponse non JSON')status='réponse invalide';
  const ms=performance.now()-t,safeError=typeof data.error==='string'&&/^[A-Z0-9_]{1,50}$/.test(data.error)?':'+data.error:'';
  const code=status===200?'200':`${status}${safeError}`;
  if(stageMetrics&&category!=='inscription')stageMetrics[category].push({ms,code});
  if(!controller.signal.aborted){const bad=typeof status==='number'?status===429||status>=500||(status>=400&&status!==409):true;rolling.push(bad);if(rolling.length>50)rolling.shift();if(rolling.length>=20&&rolling.filter(Boolean).length/rolling.length>=.10)stop('au moins 10 % d’erreurs réseau, 429, 5xx ou inattendues sur les dernières requêtes');}
  return {status,data,setCookie};
 }
 async function register(index){
  if(stopping)return;attempted++;
  const username=prefix+index.toString(36),password=randomBytes(24).toString('hex');
  const r=await call('/api/account',{action:'register',username,password},null,'inscription');
  if(r.status!==200){if(typeof r.status!=='number'||r.status>=500)uncertain++;stop(`inscription ${index+1} échouée (${r.status})`);return;}
  created++;
  const cookie=r.setCookie.split(';')[0];if(!/^chicken_session=[a-f0-9]{64}$/.test(cookie)){stop('inscription acceptée sans cookie de session valide');return;}
  players.push({cookie,game:index%2===0?'sky':'chicken',index});
 }
 async function worker(p){
  // Avoid synchronizing every player on the same timer.
  await pause(Math.random()*1500);
  while(!stopping){
   const before=Date.now(),sky=p.game==='sky',path=sky?'/api/skyjet':'/api/pilot-chicken',category=sky?'skyjet_lectures':'chicken_lectures';
   const response=await call(path,null,p.cookie,category);
   if(stopping)break;
   if(response.status===200){
    const d=response.data;let action;
    if(sky){
     const round=d.rounds?.find(r=>r.start<=d.serverTime&&d.serverTime<r.end);
     const used=round&&d.serverTime>=round.flightStart&&d.serverTime<round.crashAt&&d.usedRoundId===round.id&&d.usedSlots?.includes(0);
     if(round&&Array.isArray(d.bets)&&!d.bets.length&&!used&&d.balance>=200)action={kind:'place',id:randomUUID(),slot:0,amount:20000,autoTarget:1.01,expectedRoundId:d.serverTime<round.flightStart?round.id:round.id+1};
    }else if(d.phase==='playing')action={kind:d.step>0?'cash':'next',id:randomUUID()};
    else if(['idle','won','lost'].includes(d.phase)&&d.balance>=500)action={kind:'start',id:randomUUID(),amount:500,difficulty:'Easy',free:false};
    if(action)await call(path,action,p.cookie,sky?'skyjet_actions':'chicken_actions');
   }
   await pause(Math.max(0,(sky?3000:4000)+(Math.random()-.5)*400-(Date.now()-before)));
  }
 }
 async function spawnUntil(target){
  while(players.length<target&&!stopping){const start=attempted,n=Math.min(4,target-players.length);await Promise.all(Array.from({length:n},(_,i)=>register(start+i)));if(stopping)break;const pending=players.filter(p=>!p.started);for(const p of pending){p.started=true;tasks.push(worker(p));}if(players.length%50===0||players.length===target)console.log(`Comptes actifs : ${players.length}/${target}`);}
 }
 try{
  console.log(`Site : ${opt.base}\nPaliers : ${opt.stages.join(', ')} ; durée : ${opt.seconds} s par palier.\nPréfixe des comptes : ${prefix}\nLes comptes et mises créés resteront dans la base.`);
  for(const target of opt.stages){
   await spawnUntil(target);if(stopping)break;
   rolling.length=0;const current={skyjet_lectures:[],skyjet_actions:[],chicken_lectures:[],chicken_actions:[]};stageMetrics=current;
   console.log(`Palier ${target} démarré.`);const until=Date.now()+opt.seconds*1000;
   while(!stopping&&Date.now()<until)await pause(Math.min(500,Math.max(0,until-Date.now())));
   stageMetrics=null;
   const report={joueurs_cibles:target,joueurs_actifs:players.length,termine:!stopping,resultats:Object.fromEntries(Object.entries(current).map(([k,v])=>[k,summarize(v)]))};stages.push(report);console.log(JSON.stringify(report));
   if(stopping)break;
  }
 }catch(e){stop(e instanceof Error?e.message:'erreur inattendue');}
 finally{
  if(!stopping){stopping=true;controller.abort();}
  await Promise.allSettled(tasks);
  const report={debut:started,fin:new Date().toISOString(),site:opt.base,prefixe_comptes:prefix,comptes_inscriptions_tentees:attempted,comptes_confirmes:created,inscriptions_resultat_inconnu:uncertain,motif_arret:reason||'terminé',paliers:stages,avertissement:'Comptes et données de jeu conservés sur le site ; les délais et erreurs sont mesurés depuis cet ordinateur. Ce test ne vérifie pas directement l’intégrité de la base.'};
  await writeFile(filename,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(`Rapport : ${filename}`);
 }
 if(reason)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e instanceof Error?e.message:e);console.error('Utilise --aide pour les instructions.');process.exitCode=1;});
module.exports={options,summarize};
