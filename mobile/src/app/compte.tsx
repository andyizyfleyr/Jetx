import { useCallback, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { changeAccount, currentAccount } from '../lib/account';
import { invalidateSky } from '../lib/sky';
import { useGame } from '../store/game';

export default function Account() {
  const [account, setAccount] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true); setMessage('');
    void currentAccount().then(value => { if (active) setAccount(value); })
      .catch(() => { if (active) setMessage('Service indisponible. Réessayez plus tard.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []));

  async function submit(action: 'register' | 'login' | 'logout') {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      await changeAccount(action, username, password);
      invalidateSky();
      useGame.setState(s=>({syncReady:false,balance:0,usedRoundId:null,usedSlots:[],bets:s.bets.map(b=>({...b,status:'empty',roundId:undefined,result:undefined}))}));
      setPassword('');
      const value = await currentAccount();
      setAccount(value);
      if (action !== 'logout' && !value) setMessage('Connexion non confirmée. Vérifiez votre connexion et réessayez.');
      if (action !== 'logout' && value) router.replace('/');
      if (action === 'logout' && value) setMessage('Déconnexion non confirmée. Réessayez.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Service indisponible.');
    } finally { setBusy(false); }
  }

  return <SafeAreaView style={styles.safe}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Pressable onPress={() => router.back()} accessibilityRole="button"><Text style={styles.back}>← Retour aux jeux</Text></Pressable>
      <View style={styles.card}><Text style={styles.mark}>✦ SKYJET</Text><Text style={styles.heading}>Mon compte</Text>
        <Text style={styles.body}>Un compte est nécessaire pour jouer à SkyJet et Pilot Chicken.</Text>
        {loading ? <ActivityIndicator color="#ffd400" /> : account ? <>
          <Text style={styles.body}>Connecté en tant que <Text style={styles.bold}>{account}</Text>. Ton solde est disponible sur tes autres appareils lorsque tu te connectes avec ce compte.</Text>
          <Pressable disabled={busy} style={[styles.primary, busy && styles.disabled]} onPress={() => void submit('logout')}><Text style={styles.buttonText}>{busy ? 'Veuillez patienter…' : 'Se déconnecter'}</Text></Pressable>
        </> : <>
          <View style={styles.tabs}>{(['register', 'login'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: mode === value }} onPress={() => { setMode(value); setMessage(''); }} style={[styles.tab, mode === value && styles.selected]}><Text style={styles.tabText}>{value === 'register' ? 'Créer un compte' : 'Se connecter'}</Text></Pressable>)}</View>
          <Text style={styles.label}>Identifiant</Text><TextInput accessibilityLabel="Identifiant" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={24} placeholder="3 à 24 caractères" placeholderTextColor="#9499a6" style={styles.input}/>
          <Text style={styles.label}>Mot de passe</Text><TextInput accessibilityLabel="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128} placeholder="10 caractères minimum" placeholderTextColor="#9499a6" style={styles.input}/>
          <Pressable disabled={busy} style={[styles.primary, busy && styles.disabled]} onPress={() => void submit(mode)}><Text style={styles.buttonText}>{busy ? 'Veuillez patienter…' : mode === 'register' ? 'Créer mon compte' : 'Se connecter'}</Text></Pressable>
          <Text style={styles.note}>Conserve bien ton mot de passe : la récupération n’est pas encore disponible.</Text>
        </>}
        {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      </View>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#10121b' }, page: { flexGrow: 1, padding: 20, justifyContent: 'center' },
  back: { color: '#d7d9e2', marginBottom: 18, fontSize: 15 }, card: { backgroundColor: '#222631', borderRadius: 20, borderWidth: 1, borderColor: '#ffffff22', padding: 22, gap: 14 },
  mark: { color: '#ffd400', fontWeight: '900', fontSize: 16 }, heading: { color: '#fff', fontSize: 27, fontWeight: '800' }, body: { color: '#c9cbd4', lineHeight: 21 }, bold: { color: '#fff', fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 8 }, tab: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#343947', alignItems: 'center' }, selected: { backgroundColor: '#655e18' }, tabText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  label: { color: '#fff', fontWeight: '700', marginBottom: -8 }, input: { backgroundColor: '#151820', borderWidth: 1, borderColor: '#545969', borderRadius: 10, color: '#fff', paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  primary: { backgroundColor: '#00aa42', borderRadius: 12, padding: 15, alignItems: 'center' }, disabled: { opacity: .5 }, buttonText: { color: '#fff', fontSize: 16, fontWeight: '800' }, note: { color: '#aeb2bf', fontSize: 12, lineHeight: 18 }, error: { color: '#ff8c9a', lineHeight: 20 },
});
