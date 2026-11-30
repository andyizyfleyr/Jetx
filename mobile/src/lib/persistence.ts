import AsyncStorage from '@react-native-async-storage/async-storage';
import { useGame } from '../store/game';
// Never restore a wallet, wager or result from the old local-only prototype.
const KEY = 'skyjet-native-preferences-v2';
export async function restoreGame() {
  try {
    const data = JSON.parse(await AsyncStorage.getItem(KEY) || '{}');
    const patch: Partial<ReturnType<typeof useGame.getState>> = {};
    for (const key of ['sound','animations','autoCash'] as const) if (typeof data[key] === 'boolean') patch[key] = data[key];
    if (typeof data.autoTarget === 'number' && Number.isFinite(data.autoTarget) && data.autoTarget >= 1.01 && data.autoTarget <= 10000) patch.autoTarget = data.autoTarget;
    if (Array.isArray(data.draftAmounts) && data.draftAmounts.length === 2 && data.draftAmounts.every((v:unknown) => typeof v === 'string' && /^[0-9.,]{0,10}$/.test(v))) patch.draftAmounts = data.draftAmounts;
    useGame.setState(patch);
  } catch { /* unavailable storage is not fatal */ }
}
export function persistGame() {
  let last = '', pending = Promise.resolve();
  const save = () => { const {draftAmounts,sound,animations,autoCash,autoTarget} = useGame.getState(); const next=JSON.stringify({draftAmounts,sound,animations,autoCash,autoTarget}); if(next!==last){last=next;pending=pending.catch(()=>{}).then(()=>AsyncStorage.setItem(KEY,next)).catch(()=>{});} };
  save(); return useGame.subscribe(save);
}
