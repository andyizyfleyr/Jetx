import { create } from 'zustand';
import { MIN_BET } from '../lib/betLimits';
export type Phase = 'WAITING' | 'FLYING' | 'CRASHED';
export type Bet = { amount:number; status:'empty'|'queued'|'active'; lastAmount:number; roundId?:number; result?:{type:'won'|'lost';amount:number;roundId?:number} };
export type Player = { name:string; stake:number; target:number; cashed:boolean };
type Game = {
 feedback:{id:number;text:string;kind:'info'|'success'|'error'}|null; invalidBets:number[];
 notify:(text:string,kind?:'info'|'success'|'error')=>void; clearFeedback:(id:number)=>void;
 syncReady:boolean; actionPending:boolean; usedRoundId:number|null; usedSlots:number[]; roundId:number; phase:Phase; multiplier:number; countdown:number; balance:number; bets:Bet[]; draftAmounts:string[];
 history:{value:number;time:string}[]; players:Player[]; online:number; autoCash:boolean; autoTarget:number; autoPlay:boolean; sound:boolean; animations:boolean;
 set:(patch:Partial<Game>)=>void;
};
let feedbackId=0;
export const useGame=create<Game>(set=>({
 feedback:null,invalidBets:[],notify:(text,kind='info')=>set({feedback:{id:++feedbackId,text,kind}}),clearFeedback:id=>set(s=>s.feedback?.id===id?{feedback:null}:s),
 syncReady:false,actionPending:false,usedRoundId:null,usedSlots:[],roundId:-1,phase:'WAITING',multiplier:1,countdown:0,balance:0,
 bets:Array.from({length:2},()=>({amount:MIN_BET,lastAmount:0,status:'empty'})),draftAmounts:['200','200'],history:[],players:[],online:0,autoCash:false,autoTarget:2,autoPlay:false,sound:true,animations:true,set:patch=>set(patch),
}));
