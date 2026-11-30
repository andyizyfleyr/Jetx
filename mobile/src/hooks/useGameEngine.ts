import { useEffect } from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import { useGame, type Phase } from '../store/game';
import { refreshSky, invalidateSky, type Round } from '../lib/sky';
import { RemoteError } from '../lib/remote';

// Only the clock is interpolated locally; balances, bets and outcomes come from the server.
export function useGameEngine(enabled:boolean) {
 useEffect(()=>{
  if (!enabled) { useGame.setState({syncReady:false}); return; }
  let stopped=false,inflight=false,anchor=0,received=0,snapshotRoundId=-1,rounds:Round[]=[], authShown=false;
  const refresh=async()=>{if(inflight||stopped||AppState.currentState!=='active')return;inflight=true;const before=performance.now();try{
    const data=await refreshSky();if(stopped)return;const after=performance.now();rounds=data.rounds;snapshotRoundId=data.usedRoundId ?? -1;anchor=data.serverTime+Math.min((after-before)/2,250);received=after;authShown=false;
   }catch(e){if(!stopped){received=0;useGame.setState({syncReady:false});if(e instanceof RemoteError&&e.code==='AUTH_REQUIRED'&&!authShown){authShown=true;router.push('/compte');}}}finally{inflight=false;}};
  const tick=()=>{if(stopped)return;const now=anchor+performance.now()-received;const round=rounds.find(r=>r.start<=now&&now<r.end);if(!received||performance.now()-received>15000||!round||round.id!==snapshotRoundId){useGame.setState({syncReady:false});void refresh();return;}
   const phase:Phase=now<round.flightStart?'WAITING':now<round.crashAt?'FLYING':'CRASHED';
   const history=rounds.filter(r=>r.crashAt<=now&&Number.isFinite(r.crash)).slice(-20).reverse().map(r=>({value:r.crash,time:new Date(r.crashAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}));
   useGame.setState({syncReady:true,roundId:round.id,phase,multiplier:phase==='WAITING'?1:phase==='FLYING'?Math.exp(.00006*(now-round.flightStart)):round.crash,countdown:phase==='WAITING'?Math.max(0,Math.ceil((round.flightStart-now)/1000)):0,history});
  };
  const subscription=AppState.addEventListener('change',state=>{useGame.setState({syncReady:false});received=0;if(state==='active')void refresh();});
  void refresh();const poll=setInterval(refresh,2000),clock=setInterval(tick,100);
  return()=>{stopped=true;invalidateSky();subscription.remove();clearInterval(poll);clearInterval(clock);useGame.setState({syncReady:false});};
 },[enabled]);
}
