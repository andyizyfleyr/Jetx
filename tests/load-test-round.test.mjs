import {test} from 'node:test';
import assert from 'node:assert/strict';
import {targetAfterFlight,targetEnded} from '../lib/load-test/round.ts';
test('choose one next round only after current flight begins',()=>{
 assert.equal(targetAfterFlight({id:42,inFlight:false}),undefined);
 assert.equal(targetAfterFlight({id:42,inFlight:true}),43);
 assert.equal(targetAfterFlight({id:Number.MAX_SAFE_INTEGER,inFlight:true}),undefined);
});
test('stop only after target ends, never before or during it',()=>{
 assert.equal(targetEnded(42,43),false);assert.equal(targetEnded(43,43),false);assert.equal(targetEnded(44,43),true);
});
