import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { restoreGame, persistGame } from '../lib/persistence';
import { useFonts, Inter_400Regular, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black } from '@expo-google-fonts/inter';

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 400, fade: true });
export default function Layout() {
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black });
  const loaded = ready && (fontsLoaded || !!fontError);
  useEffect(() => { let active = true; let unsubscribe: (() => void) | undefined; void restoreGame().then(() => { if (active) { unsubscribe = persistGame(); setReady(true); } }); return () => { active = false; unsubscribe?.(); }; }, []);
  useEffect(() => { if (loaded) SplashScreen.hide(); }, [loaded]);
  if (!loaded) return null;
  return <><StatusBar style="light" /><Stack screenOptions={{ headerShown: false }} /></>;
}
