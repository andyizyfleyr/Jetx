'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {emptySite,siteSummary,percentileMs,type SiteMetrics} from '@/lib/load-test/report';
import {targetAfterFlight,targetEnded} from '@/lib/load-test/round';
import './style.css';

type ActionCounts={count:number;accepted:number;refused:number;failed:number;times:number[]};
type Actions=ActionCounts&{kinds:Record<string,ActionCounts>};
type Metrics={actions:Actions;count:number;bad:number;conflict:number;times:number[];serverTimes:number[];acquireTimes:number[];poolTimes:number[];freshTimes:number[];reuseTimes:number[];rowTimes:number[];playerTimes:number[];scheduleTimes:number[];holdTimes:number[];walletTimes:number[];settleTimes:number[];viewTimes:number[];workTimes:number[];refs:string[];codes:Record<string,number>};
type GameSelection='sky'|'chicken'|'both';
type Stage={series:number;players:number;created?:number;phase:'palier'|'préparation';complete:boolean;game:GameSelection;sky:Metrics;chicken:Metrics;site:SiteMetrics;baseline:number[];detail?:string};
type Player={token:string;game:'sky'|'chicken'};
type Data={error?:string;diagnostic?:string;reference?:string;serverTime?:number;rounds?:{id:number;start:number;end:number;flightStart:number;crashAt:number}[];bets?:unknown[];balance?:number;usedRoundId?:number;usedSlots?:number[];phase?:string;step?:number};
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const empty=():Metrics=>({actions:{count:0,accepted:0,refused:0,failed:0,times:[],kinds:{}},count:0,bad:0,conflict:0,times:[],serverTimes:[],acquireTimes:[],poolTimes:[],freshTimes:[],reuseTimes:[],rowTimes:[],playerTimes:[],scheduleTimes:[],holdTimes:[],walletTimes:[],settleTimes:[],viewTimes:[],workTimes:[],refs:[],codes:{}});
function percentile(times:number[]){const ms=percentileMs(times);return ms===undefined?'—':`${Math.round(ms)} ms`;}
const p95=(m:Metrics)=>percentile(m.times);
const actionNames:Record<string,string>={place:'Miser',start:'Démarrer',next:'Traverser',cash:'Encaisser',autre:'Autre'};
function actionsDetail(actions:Actions){return Object.entries(actions.kinds).map(([kind,a])=>`${actionNames[kind]||kind} : ${a.accepted}/${a.count} acceptées, ${a.refused} refusées, ${a.failed} erreurs, p95 ${percentile(a.times)}`).join(' · ');}
const steps=[10,25,50,100,250,500,1000];
export default function LoadTestPage(){
 const [auth,setAuth]=useState<'loading'|'allowed'|'denied'|'error'>('loading');
 const [game,setGame]=useState<GameSelection>('both');
 const [singleRound,setSingleRound]=useState(false);
 const [startAt,setStartAt]=useState(10);
 const [resetConfirm,setResetConfirm]=useState(''),[backupConfirmed,setBackupConfirmed]=useState(false),[resetBusy,setResetBusy]=useState(false),[resetMessage,setResetMessage]=useState('');
 const [database,setDatabase]=useState<{kind:'neon_pooler'|'neon_direct'|'other';max:number}|null>(null);
 const [max,setMax]=useState(100),[seconds,setSeconds]=useState(30),[confirmed,setConfirmed]=useState(false),[running,setRunning]=useState(false),[message,setMessage]=useState(''),[live,setLive]=useState(''),[results,setResults]=useState<Stage[]>([]),[activeRun,setActiveRun]=useState(false),[stopReason,setStopReason]=useState(''),[stopPosition,setStopPosition]=useState('');
 const stopRef=useRef(false),runRef=useRef<string|null>(null),abortRef=useRef<AbortController|null>(null);
 useEffect(()=>{let alive=true;fetch('/api/load-test',{cache:'no-store'}).then(async r=>{const data=r.ok?await r.json().catch(()=>null):null;if(alive){setAuth(r.ok?'allowed':r.status===401?'denied':'error');if(data?.database&&['neon_pooler','neon_direct','other'].includes(data.database.kind)&&[3,5].includes(data.database.max))setDatabase(data.database);}}).catch(()=>{if(alive)setAuth('error');});return()=>{alive=false;stopRef.current=true;abortRef.current?.abort();if(runRef.current)navigator.sendBeacon('/api/load-test',new Blob([JSON.stringify({kind:'stop',runId:runRef.current})],{type:'application/json'}));};},[]);
 async function control(body:Record<string,unknown>){
  const controller=new AbortController();let timedOut=false;const timeout=window.setTimeout(()=>{timedOut=true;controller.abort();},12000);
  let response:Response;try{response=await fetch('/api/load-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});}catch{throw Error(timedOut?'délai dépassé (12 s)':'réseau');}finally{clearTimeout(timeout);}
  let data:{error?:unknown;[key:string]:unknown};try{data=await response.json();}catch{throw Error(`HTTP ${response.status} : réponse invalide`);}
  if(!response.ok){const code=typeof data.error==='string'&&/^[A-Z_]+$/.test(data.error)?data.error:'';const diagnostic=typeof data.diagnostic==='string'&&/^[A-Z0-9_]{1,96}$/.test(data.diagnostic)?` ${data.diagnostic}`:'';const ref=typeof data.reference==='string'&&/^[a-f0-9-]{36}$/.test(data.reference)?` (réf. ${data.reference})`:'';throw Error(code==='ACTIVE_RUN'?code:`HTTP ${response.status}${code?` ${code}`:''}${diagnostic}${ref}`);}return data;
 }
 async function resetPlayers(){
  if(resetBusy||!backupConfirmed||resetConfirm!=='SUPPRIMER'||running)return;
  setResetBusy(true);setResetMessage('Suppression en cours…');
  try{
   const response=await fetch('/api/admin/reset-players',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:resetConfirm,backup:backupConfirmed}),cache:'no-store'});
   const data=await response.json();
   if(!response.ok){setResetMessage(data.error==='OWNER_WALLET_MISSING'?'Suppression annulée : solde du compte introuvable.':data.error==='AUTH_REQUIRED'?'Accès refusé. Connecte-toi avec le compte autorisé.':'Suppression non confirmée. Aucun changement ne devrait être enregistré en cas d’échec : vérifie avant de réessayer.');return;}
   setResetMessage(`Suppression terminée : ${data.removedAccounts} autre(s) compte(s) supprimé(s). Le compte andyizyfleur et son solde sont conservés.`);setResetConfirm('');setBackupConfirmed(false);
  }catch{setResetMessage('Réponse non reçue : la suppression a peut-être réussi. Vérifie avant de réessayer.');}finally{setResetBusy(false);}
 }
 async function reset(){try{await control({kind:'reset'});setActiveRun(false);setMessage('Ancien test arrêté. Tu peux en lancer un nouveau.');}catch{setMessage('Impossible d’arrêter l’ancien test.');}}
 async function run(){
  if(running||!confirmed)return;setRunning(true);setMessage('');setStopReason('');setStopPosition('');setActiveRun(false);stopRef.current=false;
  const abort=new AbortController();abortRef.current=abort;let id:string|null=null,reason='',current:Stage|null=null;
  const previousResults=results,series=(previousResults.at(-1)?.series??0)+1;
  const players:Player[]=[],workers:Promise<void>[]=[],completed:Stage[]=[],recent:boolean[]=[],baseline:number[]=[];
  let roundId:number|undefined,attempted=0;
  const halt=(why:string)=>{if(!stopRef.current){reason=why;stopRef.current=true;abort.abort();}};
  async function request(player:Player,body?:Record<string,unknown>){
   const start=performance.now(),ctrl=new AbortController(),onAbort=()=>ctrl.abort();let timedOut=false;const timeout=window.setTimeout(()=>{timedOut=true;ctrl.abort();},12000);
   abort.signal.addEventListener('abort',onAbort,{once:true});if(abort.signal.aborted)ctrl.abort();
   let status=0,invalidResponse=false,data:Data={},serverTime:number|undefined,acquireTime:number|undefined;const parts:Record<string,number>={};
   try{const response=await fetch(player.game==='sky'?'/api/skyjet':'/api/pilot-chicken',{method:body?'POST':'GET',headers:{'x-load-player':player.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:ctrl.signal,referrerPolicy:'same-origin',cache:'no-store'});status=response.status;const timing=response.headers.get('server-timing')||'';const app=timing.match(/(?:^|,)\s*app;dur=([\d.]+)/),acquisition=timing.match(/(?:^|,)\s*acquisition;dur=([\d.]+)/);if(app)serverTime=Number(app[1]);if(acquisition)acquireTime=Number(acquisition[1]);for(const name of ['pool','nouvelle','reutilisee','commun','joueur','calendrier','occupation','wallet','reglement','releve','action']){const m=timing.match(new RegExp(`(?:^|,)\\s*${name};dur=([\\d.]+)`));if(m)parts[name]=Number(m[1]);}data=await response.json();}catch{if(status>=200&&status<300){status=0;invalidResponse=true;}}finally{clearTimeout(timeout);abort.signal.removeEventListener('abort',onAbort);}
   if(!stopRef.current){
    const bad=status===0||status===429||status>=500||(status>=400&&status!==409),code=status?`${status}${status!==200&&typeof data.diagnostic==='string'&&/^[A-Z0-9_]{1,96}$/.test(data.diagnostic)?` ${data.diagnostic}`:typeof data.error==='string'&&/^[A-Z_]+$/.test(data.error)?` ${data.error}`:''}`:invalidResponse?'réponse invalide':timedOut?'délai dépassé (12 s)':'réseau';
    if(current){const metric=player.game==='sky'?current.sky:current.chicken;if(body){const a=metric.actions,kind=typeof body.kind==='string'&&['place','next','cash','start'].includes(body.kind)?body.kind:'autre';const perKind=a.kinds[kind]??={count:0,accepted:0,refused:0,failed:0,times:[]};for(const entry of [a,perKind]){entry.count++;if(status>=200&&status<300)entry.accepted++;else if(status===409)entry.refused++;else entry.failed++;entry.times.push(performance.now()-start);}}metric.count++;if(bad)metric.bad++;if(status===409)metric.conflict++;metric.times.push(performance.now()-start);if(serverTime!==undefined)metric.serverTimes.push(serverTime);if(acquireTime!==undefined)metric.acquireTimes.push(acquireTime);if(parts.pool!==undefined)metric.poolTimes.push(parts.pool);if(parts.nouvelle!==undefined)metric.freshTimes.push(parts.nouvelle);if(parts.reutilisee!==undefined)metric.reuseTimes.push(parts.reutilisee);if(parts.commun!==undefined)metric.rowTimes.push(parts.commun);if(parts.joueur!==undefined)metric.playerTimes.push(parts.joueur);if(parts.calendrier!==undefined)metric.scheduleTimes.push(parts.calendrier);if(parts.occupation!==undefined)metric.holdTimes.push(parts.occupation);if(parts.wallet!==undefined)metric.walletTimes.push(parts.wallet);if(parts.reglement!==undefined)metric.settleTimes.push(parts.reglement);if(parts.releve!==undefined)metric.viewTimes.push(parts.releve);if(parts.action!==undefined)metric.workTimes.push(parts.action);if(status>=500&&typeof data.reference==='string'&&/^[a-f0-9-]{36}$/.test(data.reference)&&metric.refs.length<3)metric.refs.push(data.reference);metric.codes[code]=(metric.codes[code]||0)+1;}
    recent.push(bad);if(recent.length>50)recent.shift();
    if(status===401)halt('Session expirée ou accès refusé.');else if(recent.length>=20&&recent.filter(Boolean).length/recent.length>=.10)halt('Arrêt automatique : trop d’erreurs ou délais dépassés.');
   }
   return {status,data};
  }
  // This is an anonymous HTML request, not a new account or a graphical test.
  async function probe(){
   const started=performance.now(),ctrl=new AbortController(),onAbort=()=>ctrl.abort();let timedOut=false;
   const timer=window.setTimeout(()=>{timedOut=true;ctrl.abort();},8000);
   abort.signal.addEventListener('abort',onAbort,{once:true});if(abort.signal.aborted)ctrl.abort();
   let code='réseau',ok=false;
   try{const response=await fetch('/',{credentials:'omit',cache:'no-store',signal:ctrl.signal});code=`HTTP ${response.status}`;const html=(response.headers.get('content-type')||'').toLowerCase().includes('text/html');await response.text();ok=response.ok&&html;if(response.ok&&!html)code='réponse non HTML';}
   catch{if(timedOut)code='délai dépassé (8 s)';}finally{clearTimeout(timer);abort.signal.removeEventListener('abort',onAbort);}
   return {ok,code,ms:performance.now()-started};
  }
  async function probeLoop(){
   while(!stopRef.current){
    const stage=current;
    if(stage){const sample=await probe();if(!stopRef.current&&current===stage){if(sample.ok){stage.site.ok++;stage.site.times.push(sample.ms);}else{stage.site.failed++;stage.site.codes[sample.code]=(stage.site.codes[sample.code]||0)+1;}}}
    await new Promise<void>(resolve=>{const finish=()=>{clearTimeout(timer);abort.signal.removeEventListener('abort',finish);resolve();};const timer=window.setTimeout(finish,stage?5000:200);abort.signal.addEventListener('abort',finish,{once:true});if(abort.signal.aborted)finish();});
   }
  }
  async function worker(player:Player){
   await delay(Math.random()*1000);
   while(!stopRef.current){
    const start=Date.now(),r=await request(player);if(stopRef.current)break;
    if(r.status===200){let action:Record<string,unknown>|undefined;const d=r.data;
     if(player.game==='sky'){
      const now=d.serverTime,round=d.rounds?.find(x=>now!==undefined&&x.start<=now&&now<x.end);
      const used=round&&now!==undefined&&now>=round.flightStart&&now<round.crashAt&&d.usedRoundId===round.id&&d.usedSlots?.includes(0);
      if(round&&now!==undefined&&Array.isArray(d.bets)&&!d.bets.length&&!used&&(d.balance??0)>=200)action={kind:'place',id:crypto.randomUUID(),slot:0,amount:20000,autoTarget:1.01,expectedRoundId:now<round.flightStart?round.id:round.id+1};
     }else if(d.phase==='playing')action={kind:(d.step??0)>0?'cash':'next',id:crypto.randomUUID()};
     else if(['idle','won','lost'].includes(d.phase||'')&&(d.balance??0)>=500)action={kind:'start',id:crypto.randomUUID(),amount:500,difficulty:'Easy',free:false};
     if(action)await request(player,action);
    }
    await delay(Math.max(0,(player.game==='sky'?3000:4000)+(Math.random()-.5)*400-(Date.now()-start)));
   }
  }
  try{
   const started=await control({kind:'start'});if(typeof started.runId!=='string')throw Error('réponse invalide');id=started.runId;runRef.current=id;
   if(stopRef.current)return;
   setLive('Mesure initiale de la page d’accueil…');
   for(let i=0;i<3&&!stopRef.current;i++){const sample=await probe();if(sample.ok)baseline.push(sample.ms);}
   if(stopRef.current)return;
   workers.push(probeLoop());
   if(singleRound&&game==='sky'){
    const target=max;
    current={series,players:target,created:0,phase:'préparation',complete:false,game,sky:empty(),chicken:empty(),site:emptySite(),baseline:[...baseline]};
    while(players.length<target&&!stopRef.current){
     setLive(`Préparation : ${players.length}/${target} joueurs. Aucune mise envoyée.`);
     const count=Math.min(25,target-players.length),data=await control({kind:'add',runId:id,count});
     if(!Array.isArray(data.tokens)||data.tokens.length!==count||data.tokens.some(token=>typeof token!=='string'))throw Error('réponse invalide');
     for(const token of data.tokens)players.push({token,game:'sky'});
     current.created=players.length;
    }
    if(!stopRef.current){
     current={series,players:target,created:players.length,phase:'palier',complete:false,game,sky:empty(),chicken:empty(),site:emptySite(),baseline:[...baseline]};
     // Read only the active round's ID and phase. Never use or expose a future outcome.
     async function activeRound(){
      const ctrl=new AbortController(),onAbort=()=>ctrl.abort(),timer=window.setTimeout(()=>ctrl.abort(),8000);
      abort.signal.addEventListener('abort',onAbort,{once:true});if(abort.signal.aborted)ctrl.abort();
      try{const response=await fetch('/api/round',{cache:'no-store',signal:ctrl.signal});if(!response.ok)throw Error('calendrier indisponible');const data=await response.json() as Data;const now=data.serverTime,round=data.rounds?.find(r=>typeof now==='number'&&r.start<=now&&now<r.end);if(!round||typeof now!=='number'||!Number.isSafeInteger(round.id))throw Error('calendrier invalide');return {id:round.id,inFlight:now>=round.flightStart};}
      finally{clearTimeout(timer);abort.signal.removeEventListener('abort',onAbort);}
     }
     const deadline=Date.now()+5*60*1000;let active:Awaited<ReturnType<typeof activeRound>>|undefined;
     setLive('En attente du vol actuel pour choisir la prochaine manche…');
     while(!stopRef.current&&Date.now()<deadline){active=await activeRound();if(targetAfterFlight(active)!==undefined)break;await delay(300);}
     if(!stopRef.current&&active&&targetAfterFlight(active)!==undefined){
      roundId=targetAfterFlight(active)!;current.detail=`Manche ciblée n° ${roundId} : une mise au maximum par joueur.`;
      setLive(`Manche ciblée n° ${roundId} : envoi des mises…`);
      const actions=players.map(player=>{attempted++;return request(player,{kind:'place',id:crypto.randomUUID(),slot:0,amount:20000,autoTarget:1.01,expectedRoundId:roundId});});
      while(!stopRef.current&&Date.now()<deadline){active=await activeRound();if(targetEnded(active.id,roundId))break;setLive(`Manche ciblée n° ${roundId} : attente de sa fin…`);await delay(1000);}
      if(!stopRef.current&&active&&targetEnded(active.id,roundId)){
       setLive('Manche terminée ; attente des réponses en cours…');await Promise.allSettled(actions);
       if(!stopRef.current){current.complete=true;reason='Manche ciblée terminée.';}
      }else if(!stopRef.current)halt('Arrêt : durée maximale de 5 minutes atteinte.');
      await Promise.allSettled(actions);
     }else if(!stopRef.current)halt('Arrêt : impossible de choisir une manche dans les 5 minutes.');
    }
   }else for(const target of steps.filter(x=>x>=startAt&&x<=max)){
    recent.length=0;current={series,players:target,created:players.length,phase:'préparation',complete:false,game,sky:empty(),chicken:empty(),site:emptySite(),baseline:[...baseline]};
    setLive(`Préparation du palier ${target} : ${players.length}/${target} joueurs.`);
    while(players.length<target&&!stopRef.current){
     const data=await control({kind:'add',runId:id,count:Math.min(25,target-players.length)});
     if(!Array.isArray(data.tokens)||data.tokens.length!==Math.min(25,target-players.length)||data.tokens.some(token=>typeof token!=='string'))throw Error('réponse invalide');
     if(stopRef.current)break;
     for(const token of data.tokens){const p:Player={token,game:game==='both'?(players.length%2?'chicken':'sky'):game};players.push(p);workers.push(worker(p));}
     current.created=players.length;setLive(`Préparation du palier ${target} : ${players.length}/${target} joueurs.`);
    }
    if(stopRef.current)break;
    recent.length=0;current={series,players:target,phase:'palier',complete:false,game,sky:empty(),chicken:empty(),site:emptySite(),baseline:[...baseline]};
    const until=Date.now()+seconds*1000;
    while(!stopRef.current&&Date.now()<until){setLive(`${target} joueurs simulés • ${Math.ceil((until-Date.now())/1000)} s restantes`);await delay(500);}
    current.complete=!stopRef.current;completed.push(current);setResults([...previousResults,...completed]);current=null;
    if(stopRef.current)break;
   }
   if(!stopRef.current&&!reason)reason='Test terminé.';
  }catch(e){const code=e instanceof Error?e.message:'indisponible';if(code==='ACTIVE_RUN'){setActiveRun(true);reason='Un test est déjà actif ou n’a pas été arrêté après fermeture.';}else if(!stopRef.current){reason=`Impossible de poursuivre le test : ${code}.`;if(current)current.detail=`Création des sessions : ${code}`;}}
  finally{
   stopRef.current=true;abort.abort();await Promise.allSettled(workers);
   if(current){if(roundId!==undefined)current.detail=`Manche ciblée n° ${roundId} · ${attempted} mises lancées · ${current.sky.actions.count} réponses mesurées ; les délais dépassés ou requêtes annulées peuvent avoir été traités par le serveur.`;completed.push(current);setResults([...previousResults,...completed]);current=null;}
   const last=completed.at(-1);const position=last?`${last.complete?'Dernier palier terminé':'Arrêt au palier'} : ${last.players} joueurs${last.phase==='préparation'?` (préparation, ${players.length} activés)`:` (${players.length} activés)`}.`:`Arrêt avant le premier palier : ${players.length} joueurs activés.`;
   setStopPosition(position);
   if(id){try{await control({kind:'stop',runId:id});}catch{reason+=' Les sessions expireront automatiquement après 30 minutes.';}}
   runRef.current=null;abortRef.current=null;setRunning(false);setLive('');setStopReason(reason||'Test arrêté.');setMessage(`${reason||'Test arrêté.'} ${position}`);
  }
 }
 function stop(){stopRef.current=true;abortRef.current?.abort();setMessage('Arrêt en cours…');}
 async function share(){
  const actionSummary=(m:Metrics)=>m.actions.count?`actions simulées : ${m.actions.accepted}/${m.actions.count} acceptées, ${m.actions.refused} refusées, ${m.actions.failed} erreurs, p95 ${percentile(m.actions.times)} (${actionsDetail(m.actions)})`:'actions simulées : aucune réponse mesurée';
  const summary=(name:string,m:Metrics,calendar:boolean)=>`${name} ${m.count} requêtes, p95 ${p95(m)}, serveur p95 ${percentile(m.serverTimes)}, acquisition p95 ${percentile(m.acquireTimes)}, connexion ${percentile(m.poolTimes)}, nouvelles (${m.freshTimes.length}) ${percentile(m.freshTimes)}, réutilisées (${m.reuseTimes.length}) ${percentile(m.reuseTimes)}, verrou commun ${percentile(m.rowTimes)}, joueur ${percentile(m.playerTimes)}${calendar?`, calendrier ${percentile(m.scheduleTimes)}`:''}, occupation connexion ${percentile(m.holdTimes)}, portefeuille ${percentile(m.walletTimes)}, règlement ${percentile(m.settleTimes)}, relevé ${percentile(m.viewTimes)}, action serveur ${percentile(m.workTimes)}, erreurs ${m.bad}, refus ${m.conflict}, ${actionSummary(m)}${Object.entries(m.codes).filter(([c])=>c!=='200').map(([c,n])=>`, ${c} : ${n}`).join('')}${m.refs.length?`, références ${m.refs.join(' / ')}`:''}`;
  const text=results.map(r=>`Série ${r.series} — ${r.phase==='préparation'?`Préparation ${r.players} joueurs (${r.created} activés)`:`${r.players} joueurs`}${r.complete?'':' (interrompu)'}${r.detail?` — ${r.detail}`:''} : ${[r.game!=='chicken'?summary('SkyJet',r.sky,true):'',r.game!=='sky'?summary('Chicken',r.chicken,false):''].filter(Boolean).join(' ; ')} ; ${siteSummary(r.site,r.baseline)}${Object.entries(r.site.codes).map(([c,n])=>`, ${c} : ${n}`).join('')}`).join('\n')+(stopPosition?`\n${stopPosition}`:'')+(stopReason?`\n${stopReason}`:'')+'\nAccueil sans session depuis ce téléphone uniquement ; création de compte, chargement complet, graphismes et boutons visuels non vérifiés. Les actions sont des appels serveur simulés.';
  try{await navigator.clipboard.writeText(text);setMessage('Résultats copiés. Tu peux les envoyer dans la conversation.');}catch{setMessage('Copie les résultats affichés ou fais une capture d’écran.');}
 }
 return <main className="load-page"><header><Link href="/">← Retour</Link><span>SKYJET · PILOT CHICKEN</span><h1>Test de charge</h1></header>
 {auth==='loading'?<p>Vérification du compte…</p>:auth==='error'?<section><p>Le service est indisponible. Réessaie plus tard.</p></section>:auth==='denied'?<section><p>Cette page est réservée au compte autorisé. Connecte-toi avec <strong>andyizyfleur</strong>.</p><Link className="load-link" href="/compte">Ouvrir mon compte</Link></section>:<>
 <section><p className="load-warning"><strong>Attention :</strong> ce test utilise les vrais serveurs et peut ralentir les joueurs ou augmenter la consommation Vercel/Neon. Les données des parties simulées restent en base.</p><p>Garde cette page ouverte pendant le test. Les joueurs sont simulés par ton téléphone, pas par 1 000 navigateurs indépendants.</p>
 <label>Jeu à tester<select value={game} disabled={running} onChange={e=>{const value=e.target.value as GameSelection;setGame(value);if(value!=='sky')setSingleRound(false);}}><option value="sky">Avion (SkyJet)</option><option value="chicken">Pilot Chicken</option><option value="both">Les deux jeux</option></select></label>
 {game==='sky'&&<label className="load-check"><input type="checkbox" checked={singleRound} disabled={running} onChange={e=>setSingleRound(e.target.checked)}/>Cibler une seule prochaine manche réelle</label>}
 {singleRound&&game==='sky'&&<p className="load-warning">Les joueurs sont préparés avant de viser la même prochaine manche : une mise maximum par joueur. Le test s’arrête après cette manche, en cas d’erreurs ou après 5 minutes. La vague peut ralentir les vrais joueurs. Le nombre maximal choisi est lancé d’un seul coup ; le palier de départ et la durée ne s’appliquent pas. Un délai dépassé ne prouve pas que la mise a échoué côté serveur.</p>}
 <p>Le nombre choisi est le total des joueurs simulés. Pour les deux jeux, ils sont répartis entre SkyJet et Chicken.</p>
 <label>Nombre maximal de joueurs<select value={max} disabled={running} onChange={e=>{const n=Number(e.target.value);setMax(n);if(startAt>n)setStartAt(n);}}>{steps.map(n=><option key={n} value={n}>{n} joueurs</option>)}</select></label>
 {!singleRound&&<label>Commencer au palier<select value={startAt} disabled={running} onChange={e=>setStartAt(Number(e.target.value))}>{steps.filter(n=>n<=max).map(n=><option key={n} value={n}>{n} joueurs</option>)}</select></label>}
 {!singleRound&&startAt>10&&<p className="load-warning">Départ direct à {startAt} : une nouvelle série crée {startAt} sessions et peut provoquer un pic de charge. Les anciens résultats ne sont pas remesurés ; les anciennes sessions sont arrêtées.</p>}
 {database&&<p>Base : {database.kind==='neon_pooler'?'Neon avec mutualisation':database.kind==='neon_direct'?'Neon en connexion directe':'type de connexion non identifié'} · jusqu’à {database.max} connexions par instance serveur.</p>}
 {!singleRound&&<label>Durée par palier<select value={seconds} disabled={running} onChange={e=>setSeconds(Number(e.target.value))}><option value={30}>30 secondes</option><option value={60}>1 minute</option><option value={120}>2 minutes</option></select></label>}
 <label className="load-check"><input type="checkbox" checked={confirmed} disabled={running} onChange={e=>setConfirmed(e.target.checked)}/>Je comprends les risques et je veux lancer le test sur le site.</label>
 {running?<button className="load-stop" onClick={stop}>Arrêter le test</button>:<button className="load-start" disabled={!confirmed} onClick={()=>void run()}>{singleRound?'Lancer sur une manche':'Lancer progressivement'}</button>}
 {activeRun&&<button className="load-secondary" onClick={()=>void reset()}>Arrêter l’ancien test</button>}
 <p role="status" className="load-status">{live||message}</p></section>
 <section><h2>Supprimer les données des joueurs</h2><p className="load-warning"><strong>Action définitive :</strong> supprime tous les autres comptes, sessions, soldes, parties, mises et historiques, y compris les données des tests. Le compte andyizyfleur, ses connexions et son solde actuel sont conservés ; ses parties et son historique sont supprimés. Les mises en cours seront supprimées sans remboursement. Les sauvegardes externes ne sont pas effacées.</p><p>Arrête tous les tests et demande aux joueurs de ne pas jouer pendant l’opération. Seule ta sauvegarde externe permet une éventuelle récupération.</p><label className="load-check"><input type="checkbox" checked={backupConfirmed} disabled={running||resetBusy} onChange={e=>setBackupConfirmed(e.target.checked)}/>J’ai sauvegardé la base et je comprends les conséquences.</label><label>Écris SUPPRIMER pour confirmer<input value={resetConfirm} disabled={running||resetBusy} onChange={e=>setResetConfirm(e.target.value)} autoComplete="off"/></label><button className="load-stop" disabled={running||resetBusy||!backupConfirmed||resetConfirm!=='SUPPRIMER'} onClick={()=>void resetPlayers()}>{resetBusy?'Suppression…':'Supprimer les données des joueurs'}</button><p role="status">{resetMessage}</p></section>
 {results.length>0&&<section><h2>Résultats</h2>{stopPosition&&<p><strong>{stopPosition}</strong></p>}{results.map((r,i)=><article className="load-result" key={i}><h3>Série {r.series} · {r.phase==='préparation'?`Préparation ${r.players} joueurs (${r.created} activés)`:`${r.players} joueurs`} {r.complete?'':'· interrompu'}</h3>{r.detail&&<p>{r.detail}</p>}<p>{siteSummary(r.site,r.baseline)}</p>{Object.keys(r.site.codes).length>0&&<small>Accueil : {Object.entries(r.site.codes).map(([c,n])=>`${c} : ${n}`).join(' · ')}</small>}
 {r.game!=='chicken'&&<><p>SkyJet : {r.sky.count} requêtes · 95 % sous {p95(r.sky)} · {r.sky.bad} erreurs · {r.sky.conflict} refus</p><p>Actions SkyJet : {r.sky.actions.count?`${r.sky.actions.accepted}/${r.sky.actions.count} acceptées · ${r.sky.actions.refused} refusées · ${r.sky.actions.failed} erreurs · p95 ${percentile(r.sky.actions.times)}`:'aucune réponse mesurée'}</p>{r.sky.actions.count>0&&<small>{actionsDetail(r.sky.actions)}</small>}<small>Occupation connexion : {percentile(r.sky.holdTimes)} · portefeuille : {percentile(r.sky.walletTimes)} · règlement : {percentile(r.sky.settleTimes)} · relevé : {percentile(r.sky.viewTimes)} · action serveur : {percentile(r.sky.workTimes)}</small><p>Serveur : 95 % sous {percentile(r.sky.serverTimes)} · accès base/verrous : {percentile(r.sky.acquireTimes)}</p><small>Connexion : {percentile(r.sky.poolTimes)} · nouvelles ({r.sky.freshTimes.length}) : {percentile(r.sky.freshTimes)} · réutilisées ({r.sky.reuseTimes.length}) : {percentile(r.sky.reuseTimes)} · verrou commun : {percentile(r.sky.rowTimes)} · joueur : {percentile(r.sky.playerTimes)} · calendrier : {percentile(r.sky.scheduleTimes)}</small>{Object.keys(r.sky.codes).some(c=>c!=='200')&&<small>SkyJet : {Object.entries(r.sky.codes).filter(([c])=>c!=='200').map(([c,n])=>`${c} : ${n}`).join(' · ')}</small>}</>}
 {r.sky.refs.length>0&&r.game!=='chicken'&&<small>Références SkyJet : {r.sky.refs.join(' · ')}</small>}
 {r.game!=='sky'&&<><p>Chicken : {r.chicken.count} requêtes · 95 % sous {p95(r.chicken)} · {r.chicken.bad} erreurs · {r.chicken.conflict} refus</p><p>Actions Chicken : {r.chicken.actions.count?`${r.chicken.actions.accepted}/${r.chicken.actions.count} acceptées · ${r.chicken.actions.refused} refusées · ${r.chicken.actions.failed} erreurs · p95 ${percentile(r.chicken.actions.times)}`:'aucune réponse mesurée'}</p>{r.chicken.actions.count>0&&<small>{actionsDetail(r.chicken.actions)}</small>}<small>Occupation connexion : {percentile(r.chicken.holdTimes)} · portefeuille : {percentile(r.chicken.walletTimes)} · règlement : {percentile(r.chicken.settleTimes)} · relevé : {percentile(r.chicken.viewTimes)} · action serveur : {percentile(r.chicken.workTimes)}</small><p>Serveur : 95 % sous {percentile(r.chicken.serverTimes)} · accès base/verrous : {percentile(r.chicken.acquireTimes)}</p><small>Connexion : {percentile(r.chicken.poolTimes)} · nouvelles ({r.chicken.freshTimes.length}) : {percentile(r.chicken.freshTimes)} · réutilisées ({r.chicken.reuseTimes.length}) : {percentile(r.chicken.reuseTimes)} · verrou commun : {percentile(r.chicken.rowTimes)} · joueur : {percentile(r.chicken.playerTimes)}</small>{Object.keys(r.chicken.codes).some(c=>c!=='200')&&<small>Chicken : {Object.entries(r.chicken.codes).filter(([c])=>c!=='200').map(([c,n])=>`${c} : ${n}`).join(' · ')}</small>}</>}
 {r.chicken.refs.length>0&&r.game!=='sky'&&<small>Références Chicken : {r.chicken.refs.join(' · ')}</small>}
 </article>)}<button className="load-secondary" onClick={()=>void share()}>Copier les résultats</button>{!running&&<button className="load-secondary" onClick={()=>{setResults([]);setStopPosition('');setStopReason('');setMessage('Résultats effacés.');}}>Effacer les résultats</button>}<p>Les séries précédentes restent affichées sur cette page tant qu’elle reste ouverte ; elles ne restaurent pas les anciennes sessions. </p><p>L’accueil est vérifié sans session depuis ce téléphone : cela ne garantit pas l’inscription ni l’accès partout. Un ralentissement est dit marqué si le p95 dépasse le double de la référence initiale d’au moins 500 ms. Les actions sont des appels serveur simulés : les boutons visuels, graphismes, création de compte et soldes ne sont pas vérifiés. Le délai total inclut la connexion du téléphone. Les détails sont des p95 séparés et comprennent aussi le temps des requêtes vers la base : ils ne s’additionnent pas. « Nouvelles » et « réutilisées » indiquent le temps total d’acquisition selon le type de connexion obtenue ; une attente dans la file peut être comprise dans les deux. « Calendrier » inclut sa lecture et son verrou. Le test ne vérifie pas directement les soldes ni la fluidité graphique.</p></section>}
 </>}</main>;
}
