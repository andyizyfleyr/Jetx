# SkyJet Android — prototype natif Expo

Cette application est une adaptation React Native, sans WebView. Les écrans SkyJet, Pilot Chicken, compte, prévisions et mode Chicken sont natifs. Leur rendu, les animations, les sons et la gestion des cookies doivent encore être vérifiés sur Android par comparaison avec le site ; la parité visuelle et le fonctionnement sur appareil ne sont pas garantis.

## Développement

Node.js 22.13 ou supérieur :

```sh
cd mobile
npm ci
npx expo start
npm run typecheck
node --test tests/remote.test.cjs
npx expo export --platform android
```

L'API utilisée par défaut est `https://skyjet-six.vercel.app`. Pour la modifier, définir `EXPO_PUBLIC_API_URL` avant de démarrer ou construire l'application. L'URL doit être HTTPS, accessible depuis le téléphone et ne pas contenir de secrets. Le compte utilise le cookie de session natif. Les mises, parties, historiques et le solde partagé sont lus et modifiés par les API serveur ; les anciennes mises et l'ancien solde locaux du prototype ne sont pas restaurés. Seules les préférences sont conservées localement. En cas de coupure, les mutations sont répétées avec le même identifiant puis un relevé serveur est demandé. La persistance effective du cookie et le comportement réseau doivent encore être vérifiés sur un appareil Android.

Pour générer le projet Android : `npx expo prebuild --platform android`. Pour compiler localement, installer le JDK et le SDK Android requis par la version Expo, configurer `JAVA_HOME` et `ANDROID_HOME`, puis `npx expo run:android`. Un appareil ou émulateur est nécessaire pour les tests. Ces outils ne sont pas inclus dans le dépôt.

Autre possibilité : avec un compte Expo et un projet EAS configuré, lancer `npx eas-cli@latest build --platform android --profile preview` pour un APK ou utiliser le profil `production` pour un AAB. La signature et l'identifiant Android `com.skyjet.demo` sont à valider avant publication. L'icône et l'écran de lancement doivent être vérifiés dans une version autonome : Expo Go ne les reproduit pas exactement.

Les visuels et sons du jeu proviennent du dossier `public` du site ; voir `assets/game/SOUND-CREDITS.md`. Ces écrans n’ont pas encore été testés sur un appareil Android. Aucun APK n’a été généré.

## Mises à jour OTA (Expo Update)

Le module `expo-updates` est installé. Les profils EAS utilisent des canaux séparés `preview` et `production` ; la politique `fingerprint` évite d'envoyer une mise à jour à un binaire natif incompatible. L'application vérifie les mises à jour à son lancement et démarre immédiatement avec la version disponible en cache. Une mise à jour téléchargée en arrière-plan sera utilisée au prochain démarrage ; elle ne redémarre pas le jeu pendant une manche. Sans réseau, la dernière version disponible reste utilisable (la synchronisation du jeu, elle, requiert le réseau).

**Activation nécessaire avant la première compilation :** aucun projet Expo n'est encore associé à ce dépôt. Dans le dossier `mobile`, se connecter soi-même à son compte Expo, puis exécuter :

```sh
npx eas-cli@latest login
npx eas-cli@latest update:configure
```

Cette configuration associe un véritable projet Expo et renseigne notamment son identifiant et `updates.url` dans la configuration. Vérifier que `runtimeVersion` conserve la politique `fingerprint`, puis générer et installer un nouveau build avec le profil souhaité. Une application déjà installée sans cette configuration ne recevra pas les mises à jour OTA. Ne pas partager les identifiants ou jetons Expo dans une conversation.

Après avoir modifié le code JavaScript ou les ressources compatibles, publier sur le canal correspondant au build installé :

```sh
npx eas-cli@latest update --channel preview --environment preview --message "Mise à jour SkyJet"
# Pour un build de production :
npx eas-cli@latest update --channel production --environment production --message "Mise à jour SkyJet"
```

Fermer et rouvrir l'application deux fois pour vérifier la réception. Les changements de modules natifs, de permissions, d'icône ou de splash nécessitent généralement un nouveau build : ils ne sont pas remplacés par OTA. Expo Go et les builds de développement ne permettent pas de valider le comportement de mise à jour d'un APK autonome. La configuration, la publication et la réception réelles restent à tester avec un compte Expo et un appareil Android.
