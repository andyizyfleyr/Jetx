'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check } from 'lucide-react';
import { difficulties, type Difficulty } from '@/lib/pilot-chicken/format';
import './style.css';

const labels:Record<Difficulty,string>={Easy:'Facile',Medium:'Moyen',Hard:'Difficile',Hardcore:'Hardcore'};
const details:Record<Difficulty,string>={Easy:'Risque le plus faible',Medium:'Risque intermédiaire',Hard:'Risque élevé',Hardcore:'Risque le plus élevé'};
export default function ChickenModePage(){
 const [current,setCurrent]=useState<Difficulty|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const router=useRouter();
 const revision=useRef(0);
 useEffect(()=>{
  let live=true,pending=false;
  const refresh=()=>{if(pending||revision.current%2!==0||document.visibilityState!=='visible')return;pending=true;const version=revision.current;
   fetch('/api/chicken-mode',{cache:'no-store'}).then(async response=>{if(response.status===401){router.replace('/compte');return;}if(!response.ok)throw Error();const data=await response.json();if(!difficulties.includes(data.difficulty))throw Error();if(live&&version===revision.current)setCurrent(data.difficulty);}).catch(()=>{if(live&&version===revision.current)setMessage('Impossible de charger le mode. Rechargez la page.');}).finally(()=>{pending=false;});};
  refresh();const interval=window.setInterval(refresh,30000);document.addEventListener('visibilitychange',refresh);
  return()=>{live=false;clearInterval(interval);document.removeEventListener('visibilitychange',refresh);};
 },[router]);
 async function select(difficulty:Difficulty){if(busy||difficulty===current)return;revision.current++;setBusy(true);setMessage('');try{const response=await fetch('/api/chicken-mode',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({difficulty})});if(response.status===401){router.replace('/compte');return;}if(!response.ok)throw Error();const data=await response.json();if(!difficulties.includes(data.difficulty))throw Error();setCurrent(data.difficulty);setMessage(`Mode ${labels[data.difficulty as Difficulty]} activé pour les nouvelles parties.`);}catch{setMessage('Impossible de changer le mode. Réessayez.');}finally{revision.current++;setBusy(false);}}
 return <main className="chicken-mode-page"><header><Link href="/pilot-chicken" aria-label="Retour au jeu"><ArrowLeft size={22}/></Link><div><span>PILOT CHICKEN</span><h1>Mode de jeu</h1></div></header><section><h2>Choisis la difficulté</h2><p>Ce choix est commun à tous les joueurs et s’applique aux nouvelles parties. Les parties déjà commencées gardent leur mode.</p><div className="chicken-mode-odds">Cotes <strong>Easy</strong> pour tous les modes</div><div className="chicken-mode-list" role="group" aria-label="Difficulté Chicken">{difficulties.map(d=><button key={d} disabled={!current||busy} aria-pressed={current===d} className={current===d?'selected':''} onClick={()=>void select(d)}><span><strong>{labels[d]}</strong><small>{details[d]}</small></span>{current===d?<span className="chicken-mode-check"><Check size={19}/> Actif</span>:<span className="chicken-mode-pick">Activer</span>}</button>)}</div><p className="chicken-mode-message" role="status">{busy?'Modification en cours…':message || (!current?'Chargement…':'')}</p><Link href="/pilot-chicken" className="chicken-mode-return">Retour au jeu</Link></section></main>;
}
