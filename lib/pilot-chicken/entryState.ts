/** Reset only the presentation of a completed game on entry. The server keeps
 * the settlement and history; an unfinished wager must remain resumable. */
export function chickenEntryState<T extends {phase:'idle'|'playing'|'won'|'lost';step:number;stake:number;multiplier:number;free:boolean}>(state:T):T {
 if (state.phase !== 'won' && state.phase !== 'lost') return state;
 return {...state,phase:'idle',step:0,stake:0,multiplier:1,free:false};
}
