/** Spread background polls without making the maximum sync interval longer. */
export function skyPollInterval(bets:readonly {status:'empty'|'queued'|'active'}[],random:number=0.5) {
 const active=bets.some(b=>b.status!=='empty');
 const fraction=Math.max(0,Math.min(1,random));
 // The engine checks every 250 ms, so reserve that extra time in the budget.
 return (active?2500:8000)+fraction*(active?250:750);
}
