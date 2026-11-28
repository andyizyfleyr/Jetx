'use client';
import { useShallow } from 'zustand/react/shallow';
import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { useGame, type Bet } from '@/store/game';
import { skyCommand } from '@/lib/centralSky';
import { displayBetStatus } from '@/lib/skyjetBetDisplay';
import { MIN_BET, MAX_BET, QUICK_BETS, isValidBetAmount } from '@/lib/betLimits';
const money = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BetCard({ bet, index, amount, setAmount }: { bet: Bet; index: number; amount: string; setAmount: (value: string) => void }) {
  const [error, setError] = useState('');
  const {multiplier,balance,phase,invalidBets,set,syncReady,actionPending,pendingSlots,roundId,usedRoundId,usedSlots}=useGame(useShallow(s=>({multiplier:s.multiplier,balance:s.balance,phase:s.phase,invalidBets:s.invalidBets,set:s.set,syncReady:s.syncReady,actionPending:s.actionPending,pendingSlots:s.pendingSlots,roundId:s.roundId,usedRoundId:s.usedRoundId,usedSlots:s.usedSlots})));
  const status=displayBetStatus(bet,phase,roundId);
  const thisPending=actionPending && pendingSlots.includes(index);
  const invalid = invalidBets.includes(index);
  const value=Number(amount.replace(',', '.'));
  const alreadyPlayed=phase==='FLYING' && usedRoundId===roundId && usedSlots.includes(index);

  const update = (value: string) => { setAmount(value); setError(''); if (invalid) set({ invalidBets: useGame.getState().invalidBets.filter(i => i !== index) }); };
  const submit = () => {
    const value = Number(amount.replace(',', '.'));
    if (!isValidBetAmount(value)) { setError('Mise : 200 à 10 000 ₣'); return; }
    if (value > balance) { setError('Solde insuffisant'); return; }
    void skyCommand('place',index,value); setError('');
  };
  return <motion.div initial={false} animate={{ opacity: 1 }} className={`bet-card ${bet.status} ${invalid && status === 'empty' ? 'invalid-bet' : ''}`}>
    {status === 'empty' && alreadyPlayed ? <>
      <div className="bet-caption">{bet.result?.roundId === roundId && bet.result.type === 'won' ? 'Gain encaissé' : 'Mise terminée'}</div>
      <div className="bet-value">{bet.result?.roundId === roundId && bet.result.type === 'won' ? `${money(bet.result.amount)} ₣` : 'En attente du prochain tour'}</div>
      <button className="bet-button bet-green" disabled>Manche terminée pour cette case</button>
    </> : status === 'empty' ? <>
      <span className="sr-only" aria-live="polite">{bet.result ? (bet.result.type === 'won' ? `Gain encaissé : ${money(bet.result.amount)} ₣` : 'Mise perdue') : ''}</span>
      <div className="amount-control">
        <button aria-label={`Diminuer la mise ${index + 1}`} onClick={() => update(String(Math.min(MAX_BET, Math.max(MIN_BET, (Number(amount.replace(',', '.')) || MIN_BET) - 100))))}><Minus size={16} /></button>
        <label><span className="sr-only">Montant de la mise {index + 1}</span><input aria-invalid={invalid || !!error} inputMode="decimal" value={amount} maxLength={10} onChange={e => update(e.target.value.replace(/[^0-9.,]/g, ''))} /><span className="currency-symbol" aria-label="franc CFA">₣</span></label>
        <button aria-label={`Augmenter la mise ${index + 1}`} onClick={() => update(String(Math.min(MAX_BET, Math.max(MIN_BET, (Number(amount.replace(',', '.')) || MIN_BET) + 100))))}><Plus size={16} /></button>
      </div>
      <div className="quick-bets">{QUICK_BETS.map(n => <button key={n} className={value === n ? 'chosen' : ''} onClick={() => update(String(n))}>{n.toLocaleString('fr-FR')} ₣</button>)}</div>
      {(error || (syncReady && isValidBetAmount(value) && value>balance)) && <div className="card-error" role="status">{error || 'Solde insuffisant.'}</div>}
      <button className="bet-button bet-green" disabled={!syncReady || actionPending || alreadyPlayed} onClick={submit}>{thisPending?'Patientez…':phase!=='WAITING'?'Miser · prochain tour':'Miser'}</button>
    </> : <>
      <div className="bet-caption">{status === 'active' ? 'Vous gagnez' : status === 'queued' ? (bet.roundId!==undefined && bet.roundId>roundId ? 'Mise placée · prochain tour' : 'Mise placée · cette manche') : 'Règlement en cours'}</div>
      <div className="bet-value">{money(status === 'active' ? Math.min(bet.capPayout ?? Infinity, Math.floor(bet.amount * multiplier * 100) / 100) : bet.amount)} ₣</div>
      <button className={`bet-button ${status === 'active' ? 'bet-green' : 'bet-red'}`} disabled={!syncReady || actionPending || status==='settling'} onClick={() => { void skyCommand(status==='active'?'cash':'cancel',index); }}>{thisPending ? 'Patientez…' : status === 'settling' ? 'Règlement…' : status === 'active' ? 'Encaisser' : 'Annuler'}</button>
    </>}
  </motion.div>;
}
