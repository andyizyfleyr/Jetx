/** Keep active wagers responsive; idle screens need fewer background reads. */
export function skyPollInterval(bets:readonly {status:'empty'|'queued'|'active'}[]) {
 return bets.some(b=>b.status!=='empty') ? 3000 : 9000;
}
