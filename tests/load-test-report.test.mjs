import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptySite,siteSummary,percentileMs} from '../lib/load-test/report.ts';
test('reports observations without claiming availability when there are no samples',()=>{
 assert.match(siteSummary(emptySite(),[]),/aucune vérification terminée/);
 assert.match(siteSummary({ok:0,failed:2,times:[],codes:{}},[]),/0\/2 réponses HTML reçues, 2 échecs/);
 assert.match(siteSummary({ok:2,failed:0,times:[100,900],codes:{}},[100,110,120]),/données insuffisantes/);
});
test('compares phone observations against the initial baseline using documented thresholds',()=>{
 assert.equal(percentileMs([1,2,3]),3);assert.equal(percentileMs([]),undefined);
 const metric={ok:4,failed:0,times:[100,200,300,1000],codes:{}};
 assert.match(siteSummary(metric,[100,110,120]),/ralentissement marqué/);
 assert.match(siteSummary({...metric,times:[100,200,300,400]},[300,310,320]),/pas de ralentissement marqué détecté/);
 assert.match(siteSummary({...metric,times:[2100,2200,2300,2400]},[1900,1950,2000]),/accueil lent/);
 assert.match(siteSummary(metric,[]),/données insuffisantes/);
});
