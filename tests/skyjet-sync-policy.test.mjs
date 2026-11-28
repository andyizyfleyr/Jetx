import test from 'node:test';
import assert from 'node:assert/strict';
import {skyPollInterval} from '../lib/skySyncPolicy.ts';
test('idle polls are reduced while queued and active wagers retain fast sync',()=>{
 assert.equal(skyPollInterval([{status:'empty'},{status:'empty'}]),9000);
 assert.equal(skyPollInterval([{status:'queued'},{status:'empty'}]),3000);
 assert.equal(skyPollInterval([{status:'empty'},{status:'active'}]),3000);
});
