// Phone-side probes only: these results cannot establish worldwide availability
// or whether a real person can register and interact with the graphical UI.
export type SiteMetrics={ok:number;failed:number;times:number[];codes:Record<string,number>};
export const emptySite=():SiteMetrics=>({ok:0,failed:0,times:[],codes:{}});
export function percentileMs(times:number[]):number|undefined{
 if(!times.length)return undefined;
 const sorted=[...times].sort((a,b)=>a-b);
 return sorted[Math.ceil(sorted.length*.95)-1];
}
export function siteSummary(site:SiteMetrics,baseline:number[]):string {
 const count=site.ok+site.failed;
 if(!count)return 'Accueil sans session : aucune vérification terminée.';
 const p95=percentileMs(site.times);
 const sorted=[...baseline].sort((a,b)=>a-b),base=sorted.length?sorted[Math.floor(sorted.length/2)]:undefined;
 const delay=p95===undefined?'—':`${Math.round(p95)} ms`;
 let speed='données insuffisantes pour comparer';
 if(p95!==undefined&&site.ok>=3&&base!==undefined&&baseline.length>=2){
  if(p95>=base*2&&p95-base>=500)speed='ralentissement marqué par rapport au début';
  else if(p95>=2000)speed='accueil lent (p95 au moins 2 s)';
  else speed='pas de ralentissement marqué détecté';
 }
 return `Accueil sans session : ${site.ok}/${count} réponses HTML reçues, ${site.failed} échecs, p95 ${delay} ; ${speed}${base===undefined?'':` (référence initiale ${Math.round(base)} ms)`}`;
}
