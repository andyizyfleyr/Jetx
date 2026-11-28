import test from 'node:test';
import assert from 'node:assert/strict';
import { actionFeedback, settlementFeedback } from '../lib/skyFeedback.ts';
const before=[{slot:0,amount:200,roundId:7,status:'active'},{slot:1,amount:500,roundId:8,status:'queued'}];
test('notifications use confirmed bets, refunds and exact payouts',()=>{
 assert.match(actionFeedback([{kind:'place',slot:1}],[],[before[1]],[],7).text,/prochaine manche/);
 assert.match(actionFeedback([{kind:'cancel',slot:1}],before,[],[],7).text,/500,00/);
 assert.match(actionFeedback([{kind:'cash',slot:0}],before,[],[{slot:0,roundId:7,type:'won',amount:246.35}],7).text,/246,35/);
 assert.equal(actionFeedback([{kind:'cash',slot:0}],before,[],[],7),null);
});
test('only observed server settlements notify, without double notification',()=>{
 const result={slot:0,roundId:7,type:'lost',amount:200};
 assert.match(settlementFeedback(before,[result]).text,/Mise perdue/);
 assert.equal(settlementFeedback([],[result]),null);
 assert.equal(settlementFeedback(before,[{...result,roundId:8}]),null);
});
