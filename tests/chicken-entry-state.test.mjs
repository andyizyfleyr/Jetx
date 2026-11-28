import test from 'node:test';
import assert from 'node:assert/strict';
import { chickenEntryState } from '../lib/pilot-chicken/entryState.ts';

const history=[{id:'one',won:false,payout:0}];
for (const phase of ['lost','won']) test(`partie ${phase} réinitialisée à l'entrée sans effacer l'historique`,()=>{
 const data={phase,step:5,stake:500,multiplier:1.51,free:true,freeAvailable:false,balance:29500,history};
 const entry=chickenEntryState(data);
 assert.deepEqual(entry,{...data,phase:'idle',step:0,stake:0,multiplier:1,free:false});
 assert.equal(data.phase,phase);
});
test('partie en cours reprise sans modification de la mise, du solde ou du mode',()=>{
 const playing={phase:'playing',step:8,stake:500,multiplier:2.4,free:true,freeAvailable:false,balance:29500,history,difficulty:'Hardcore',oddsDifficulty:'Easy'};
 assert.deepEqual(chickenEntryState(playing),playing);
});
test('partie déjà au repos reste inchangée',()=>{
 const idle={phase:'idle',step:0,stake:0,multiplier:1,free:false};
 assert.deepEqual(chickenEntryState(idle),idle);
});
