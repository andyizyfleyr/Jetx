import test from 'node:test';
import assert from 'node:assert/strict';
import { displayBetStatus, betActionColor } from '../lib/skyjetBetDisplay.ts';

test('buttons follow the current flight phase without modifying server bets',()=>{
 const bet={status:'queued',roundId:7};
 assert.equal(displayBetStatus(bet,'WAITING',7),'queued');
 assert.equal(displayBetStatus(bet,'FLYING',7),'active');
 assert.equal(displayBetStatus(bet,'CRASHED',7),'settling');
 assert.equal(displayBetStatus(bet,'WAITING',8),'settling');
 assert.equal(bet.status,'queued');
});
test('future bets stay cancellable during flight and after crash',()=>{
 const next={status:'queued',roundId:8};
 assert.equal(displayBetStatus(next,'FLYING',7),'queued');
 assert.equal(displayBetStatus(next,'CRASHED',7),'queued');
 assert.equal(displayBetStatus(next,'WAITING',8),'queued');
 assert.equal(displayBetStatus(next,'FLYING',8),'active');
});

test('la couleur de la carte suit la phase affichée, même avant le prochain relevé serveur',()=>{
 const pending={status:'queued',roundId:7};
 assert.equal(displayBetStatus(pending,'WAITING',7),'queued');
 assert.equal(displayBetStatus(pending,'FLYING',7),'active');
 assert.equal(displayBetStatus(pending,'CRASHED',7),'settling');
});

test('la couleur correspond à la commande : règlement neutre, mise et encaissement verts',()=>{
 assert.equal(betActionColor('empty'),'bet-green');
 assert.equal(betActionColor('active'),'bet-green');
 assert.equal(betActionColor('queued'),'bet-red');
 assert.equal(betActionColor('settling'),'bet-neutral');
});
