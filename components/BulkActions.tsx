'use client';
import { useShallow } from 'zustand/react/shallow';
import { useGame } from '@/store/game';
import { skyBatch } from '@/lib/centralSky';
import { displayBetStatus } from '@/lib/skyjetBetDisplay';
import { isValidBetAmount } from '@/lib/betLimits';
const money = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Kept outside the scrolling area so round actions are always within reach. */
export default function BulkActions({ amounts }: { amounts: string[] }) {
  const {bets,phase,multiplier,notify,set,syncReady,actionPending,roundId,usedRoundId,usedSlots}=useGame(useShallow(s=>({bets:s.bets,phase:s.phase,multiplier:s.multiplier,notify:s.notify,set:s.set,syncReady:s.syncReady,actionPending:s.actionPending,roundId:s.roundId,usedRoundId:s.usedRoundId,usedSlots:s.usedSlots})));
  const statuses=bets.map(b=>displayBetStatus(b,phase,roundId));
  const eligible=(i:number)=>statuses[i]==='empty' && !(phase==='FLYING' && usedRoundId===roundId && usedSlots.includes(i));
  const active=bets.filter((_,i)=>statuses[i]==='active'), queued=bets.filter((_,i)=>statuses[i]==='queued'), free=bets.filter((_,i)=>eligible(i));
  const values = amounts.map(value => Number(value.replace(',', '.')));
  const totalPlace = bets.reduce((sum, bet, i) => sum + (eligible(i) && isValidBetAmount(values[i]) ? Math.round(values[i] * 100) / 100 : 0), 0);
  const totalQueued = queued.reduce((sum, bet) => sum + bet.amount, 0);
  const totalActive = active.reduce((sum, bet) => sum + Math.min(bet.capPayout ?? Infinity, Math.floor(bet.amount * multiplier * 100) / 100), 0);
  const placeEverything = () => {
    const invalid = bets.map((bet, i) => eligible(i) && !isValidBetAmount(values[i]) ? i : -1).filter(i => i >= 0);
    set({ invalidBets: invalid });
    if(invalid.length){notify('Vérifiez les montants surlignés : entre 200 ₣ et 10 000 ₣.', 'error');return;}
    const actions=bets.flatMap((bet,i)=>eligible(i)?[{kind:'place' as const,slot:i,amount:values[i]}]:[]);
    if(actions.length)void skyBatch(actions);
  };
  return <div className="bulk-fixed">
    <div className="bulk-actions classic-actions" aria-label="Actions groupées">
      {phase === 'FLYING' && active.length > 0 ? <button className="all-button all-green" disabled={!syncReady || actionPending} onClick={() => { void skyBatch(bets.flatMap((_,i)=>statuses[i]==='active'?[{kind:'cash' as const,slot:i}]:[])); }}><strong>{actionPending?'Patientez…':'Tout encaisser'}</strong><span>{money(totalActive)} ₣</span></button>
        : queued.length > 0 ? <button className="all-button all-red" disabled={!syncReady || actionPending} onClick={() => { void skyBatch(bets.flatMap((_,i)=>statuses[i]==='queued'?[{kind:'cancel' as const,slot:i}]:[])); }}><strong>{actionPending?'Patientez…':'Tout annuler'}</strong><span>{money(totalQueued)} ₣</span></button>
        : <button className="all-button all-place" disabled={!syncReady || actionPending || free.length === 0} onClick={placeEverything}><strong>{actionPending?'Patientez…':'Placer toutes les mises'}</strong><span>{money(totalPlace)} ₣{phase !== 'WAITING' ? ' · prochaine manche' : ''}</span></button>}
    </div>
  </div>;
}
