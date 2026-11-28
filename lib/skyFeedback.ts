export type FeedbackBet = { slot: number; amount: number; roundId: number; status: 'active' | 'queued' };
export type FeedbackResult = { slot: number; roundId: number; type: 'won' | 'lost'; amount: number };
type Operation = { kind: 'place' | 'cancel' | 'cash'; slot: number; amount?: number };
const money = (value: number) => value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Feedback must describe confirmed server results, never an estimated payout. */
export function actionFeedback(operations: Operation[], before: FeedbackBet[], after: FeedbackBet[], results: FeedbackResult[], roundId: number) {
 const kind = operations[0]?.kind;
 if (!kind || operations.some(op => op.kind !== kind)) return null;
 const slots = new Set(operations.map(op => op.slot));
 if (kind === 'place') {
  const placed = after.filter(b => slots.has(b.slot));
  if (placed.length !== slots.size) return null;
  const next = placed.some(b => b.roundId > roundId);
  if (operations.length > 1) return { text: `Mises placées pour ${next ? 'la prochaine manche' : 'cette manche'}.`, kind: 'success' as const, cash: false };
  return { text: `Mise de ${money(placed[0].amount)} ₣ placée pour ${next ? 'la prochaine manche' : 'cette manche'}.`, kind: 'info' as const, cash: false };
 }
 if (kind === 'cancel') {
  const cancelled = before.filter(b => slots.has(b.slot));
  if (cancelled.length !== slots.size) return null;
  return { text: `${operations.length > 1 ? 'Mises annulées' : 'Mise annulée'} : ${money(cancelled.reduce((n,b)=>n+b.amount,0))} ₣ remboursés.`, kind: 'success' as const, cash: false };
 }
 const paid = results.filter(r => slots.has(r.slot) && r.type === 'won');
 if (paid.length !== slots.size) return null;
 const total = paid.reduce((n,r)=>n+r.amount,0);
 const stake = before.filter(b=>slots.has(b.slot)).reduce((n,b)=>n+b.amount,0);
 // The effective ratio comes from actual credited amounts, not the displayed clock.
 const ratio = stake > 0 && paid.length === 1 ? ` à ${(total/stake).toFixed(2)}x` : '';
 return { text: `${operations.length > 1 ? 'Gains encaissés' : 'Mise encaissée'} : ${money(total)} ₣${ratio}.`, kind: 'success' as const, cash: true };
}

export function settlementFeedback(before: FeedbackBet[], results: FeedbackResult[]) {
 const settled = results.filter(r=>before.some(b=>b.slot===r.slot && b.roundId===r.roundId));
 if (!settled.length) return null;
 const won=settled.filter(r=>r.type==='won'), lost=settled.filter(r=>r.type==='lost');
 const notes:string[]=[];
 if(won.length)notes.push(`Gain encaissé : ${money(won.reduce((n,r)=>n+r.amount,0))} ₣.`);
 if(lost.length)notes.push(`${lost.length>1?'Mises perdues':'Mise perdue'} : ${money(lost.reduce((n,r)=>n+r.amount,0))} ₣.`);
 return {text:notes.join(' '),kind:lost.length?'error' as const:'success' as const,cash:won.length>0};
}
