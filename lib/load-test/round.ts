// A target is chosen only after the current flight has started. The server's
// existing expectedRoundId validation prevents late requests betting elsewhere.
export function targetAfterFlight(active:{id:number;inFlight:boolean}):number|undefined {
 return Number.isSafeInteger(active.id)&&active.inFlight&&Number.isSafeInteger(active.id+1)?active.id+1:undefined;
}
export function targetEnded(activeId:number,targetId:number):boolean {
 return Number.isSafeInteger(activeId)&&Number.isSafeInteger(targetId)&&activeId>targetId;
}
