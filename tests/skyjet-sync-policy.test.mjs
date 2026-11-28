import test from 'node:test';
import assert from 'node:assert/strict';
import {skyPollInterval} from '../lib/skySyncPolicy.ts';
test('polls are spread without increasing the maximum delay',()=>{
 const idle=[{status:'empty'},{status:'empty'}],active=[{status:'queued'},{status:'empty'}];
 assert.equal(skyPollInterval(idle,0),8000);
 assert.equal(skyPollInterval(idle,1)+250,9000);
 assert.equal(skyPollInterval(active,0),2500);
 assert.equal(skyPollInterval(active,1)+250,3000);
 assert.equal(skyPollInterval([{status:'active'}],1)+250,3000);
});
