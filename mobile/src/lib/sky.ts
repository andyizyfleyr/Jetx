import { router } from 'expo-router';
import { useGame, type Bet } from '../store/game';
import { actionId, message, remote, RemoteError } from './remote';
export type Round = {id:number;start:number;flightStart:number;crashAt:number;end:number;crash:number};
type Snapshot = {usedRoundId:number|null;usedSlots:number[];balance:number;bets:{slot:number;amount:number;roundId:number;status:'active'|'queued'}[];results?:{slot:number;type:'won'|'lost';amount:number;roundId:number}[];serverTime:number;rounds:Round[]};
type Operation = {kind:'place'|'cancel'|'cash';slot:number;amount?:number};
let epoch=0, busy=false;
function apply(data:Snapshot) {
 if (!Number.isFinite(data.balance) || !Array.isArray(data.bets)) throw Error('Réponse invalide');
 useGame.setState(s=>({balance:data.balance,usedRoundId:data.usedRoundId,usedSlots:data.usedSlots||[],bets:s.bets.map((old,i)=>{const bet=data.bets.find(b=>b.slot===i),result=data.results?.find(r=>r.slot===i);return bet?{...old,...bet,lastAmount:bet.amount,result:undefined}:{...old,status:'empty',roundId:undefined,result:result?{type:result.type,amount:result.amount,roundId:result.roundId}:undefined} as Bet;})}));
}
export function invalidateSky() { epoch++; }
export async function refreshSky() {
 const version=epoch; const data=await remote<Snapshot>('/api/skyjet');
 if (!Array.isArray(data.rounds) || !Number.isFinite(data.serverTime)) throw Error('Réponse invalide');
 if(version===epoch && !busy) apply(data);
 return data;
}
export async function skyAction(ops:Operation[]) {
 const state=useGame.getState(); if (busy || !state.syncReady || !ops.length) return;
 busy=true;epoch++;const actionEpoch=epoch;useGame.setState({actionPending:true});
 const actions=ops.map(op=>op.kind==='place'?{kind:op.kind,slot:op.slot,amount:Math.round((op.amount||0)*100),autoTarget:state.autoCash?state.autoTarget:null,expectedRoundId:state.phase==='WAITING'?state.roundId:state.roundId+1}:{kind:op.kind,slot:op.slot});
 const id=actionId();const body=actions.length===1?{id,...actions[0]}:{id,kind:'batch',actions};
 try { const data=await remote<Snapshot>('/api/skyjet',body); if (actionEpoch!==epoch) return; apply(data); useGame.getState().notify(ops[0].kind==='place'?'Mise placée.':ops[0].kind==='cash'?'Encaissement effectué.':'Mise annulée.','success'); }
 catch(error){if(actionEpoch!==epoch)return;useGame.getState().notify(message(error),'error');if(error instanceof RemoteError && error.code==='AUTH_REQUIRED') router.push('/compte'); try { const data=await remote<Snapshot>('/api/skyjet');if(actionEpoch===epoch)apply(data); } catch { useGame.setState({syncReady:false}); }}
 finally {epoch++;busy=false;useGame.setState({actionPending:false});}
}
