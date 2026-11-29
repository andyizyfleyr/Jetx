'use client';
import {useState} from 'react';
import {LogOut} from 'lucide-react';

export default function LogoutButton({className}:{className:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function logout(){
  if(busy)return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'}),cache:'no-store'});
   if(!response.ok)throw new Error();
   // Full navigation clears any client-side game and wallet state.
   window.location.href=window.location.origin+'/compte';
  }catch{setBusy(false);setError('Déconnexion impossible. Réessaie.');}
 }
 return <><button type="button" className={className} onClick={()=>void logout()} disabled={busy}><LogOut size={19}/><span>{busy?'Déconnexion…':'Se déconnecter'}</span></button>{error&&<p role="alert">{error}</p>}</>;
}
