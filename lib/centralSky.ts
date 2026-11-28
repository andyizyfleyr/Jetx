'use client';
import { useGame, type Bet } from '@/store/game';
import { SkySnapshotGuard } from '@/lib/skySnapshotGuard';
import { actionFeedback, settlementFeedback, type FeedbackBet } from '@/lib/skyFeedback';
import { playSound } from '@/lib/audio';
import type { SharedRound } from '@/lib/sharedRounds';
export const centralSkyEnabled=true;
let busy=false;
const snapshotGuard = new SkySnapshotGuard();
type ServerBet={slot:number;amount:number;roundId:number;status:'active'|'queued';capPayout:number|null};
type ServerResult={slot:number;roundId:number;type:'won'|'lost';amount:number};
const currentBets = (): FeedbackBet[] => useGame.getState().bets.flatMap((b,slot)=>b.status!=='empty' && b.roundId!==undefined ? [{slot,amount:b.amount,roundId:b.roundId,status:b.status}] : []);
function announce(feedback: {text:string;kind:'info'|'success'|'error';cash:boolean}|null) { if(!feedback)return; const s=useGame.getState(); if(feedback.cash)playSound('cash',s.sound); s.notify(feedback.text,feedback.kind); }
export function applySkySnapshot(data:{balance:number;usedRoundId:number|null;usedSlots:number[];bets:ServerBet[];results?:ServerResult[]}) {
 if(!Number.isFinite(data.balance)||!Array.isArray(data.bets)||!Array.isArray(data.usedSlots))throw Error('Réponse invalide');
 useGame.setState(s=>({balance:data.balance,usedRoundId:data.usedRoundId,usedSlots:data.usedSlots,bets:s.bets.map((old,i)=>{const b=data.bets.find(x=>x.slot===i);const result=data.results?.find(x=>x.slot===i);return b?{...old,amount:b.amount,lastAmount:b.amount,roundId:b.roundId,status:b.status,capPayout:b.capPayout??undefined,result:undefined}:({...old,status:'empty',roundId:undefined,capPayout:undefined,result:result?{type:result.type,amount:result.amount,roundId:result.roundId}:undefined} as Bet);})}));
}
export async function refreshSky(force=false,signal?:AbortSignal):Promise<{serverTime:number;rounds:SharedRound[];usedRoundId:number|null}>{const current=snapshotGuard.capture();const response=await fetch('/api/skyjet',{cache:'no-store',signal});if(response.status===401){window.location.href=window.location.origin+'/compte';throw Error('Compte requis');}if(!response.ok)throw Error('Service indisponible');const data=await response.json();if(!Number.isFinite(data.serverTime)||!Array.isArray(data.rounds)||!data.rounds.length)throw Error('Réponse invalide');if(snapshotGuard.canApply(current,force)){const before=currentBets();applySkySnapshot(data);if(!force)announce(settlementFeedback(before,data.results ?? []));}return {serverTime:data.serverTime,rounds:data.rounds,usedRoundId:data.usedRoundId};}
export async function skyCommand(kind:'place'|'cancel'|'cash',slot:number,amount?:number){
 return skyBatch([{kind,slot,amount}]);
}
export async function skyBatch(operations:{kind:'place'|'cancel'|'cash';slot:number;amount?:number}[]){
 if(busy)return false;busy=true;useGame.setState({actionPending:true,pendingSlots:operations.map(o=>o.slot)});snapshotGuard.beginAction();
 try {const state=useGame.getState();const before=currentBets();const actions=operations.map(({kind,slot,amount})=>({kind,slot,...(kind==='place'?{amount:Math.round((amount||0)*100),autoTarget:state.autoCash?state.autoTarget:null,expectedRoundId:state.phase==='WAITING'?state.roundId:state.roundId+1}:{})}));const body=actions.length===1?{id:crypto.randomUUID(),...actions[0]}:{id:crypto.randomUUID(),kind:'batch',actions};
 let response:Response|undefined;for(let n=0;n<2;n++){try{response=await fetch('/api/skyjet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});break;}catch{if(n)throw Error('Connexion interrompue');}}
  if(!response)throw Error('Connexion interrompue');if(response.status===401){window.location.href=window.location.origin+'/compte';throw Error('Compte requis');}const data=await response.json();if(!response.ok){const code=String(data.error||'');throw Error(code==='INVALID_ROUND'?'La manche vient de changer. Réessayez.':code==='GAME_IN_PROGRESS'?'La mise de cette case a changé. Vérifiez le bouton et réessayez.':code==='INSUFFICIENT_BALANCE'?(operations.length>1?'Solde insuffisant pour toutes les mises libres.':'Solde insuffisant.'):'Action indisponible.');}applySkySnapshot(data);announce(actionFeedback(operations,before,data.bets,data.results ?? [],state.roundId));return true;
 }catch(e){useGame.getState().notify(e instanceof Error?e.message:'Connexion interrompue','error');try{await refreshSky(true);}catch{useGame.setState({syncReady:false});}return false;}finally{snapshotGuard.endAction();busy=false;useGame.setState({actionPending:false,pendingSlots:[]});}
}
