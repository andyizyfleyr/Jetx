# Tester le site avec des joueurs simulés

Le fichier `scripts/test-charge.cjs` utilise Node.js 20 ou plus et ne demande aucune installation de bibliothèque ni aucun accès à Neon. Il simule des sessions qui envoient des requêtes aux API des deux jeux ; ce ne sont pas des navigateurs complets.

## Avant de commencer

- Un test en production **peut ralentir le site pour les vrais joueurs**, faire augmenter la consommation ou atteindre des limites Vercel/Neon. Choisir une période calme et surveiller les tableaux de bord Vercel et Neon.
- Le script **crée de nouveaux comptes, des mises et de l'historique** sur le site ciblé. Ces données restent en base après le test : le site ne dispose pas de suppression automatique des comptes de test. Le programme ne supprime jamais d'autres données. Faire de préférence le test sur un environnement isolé.
- Les sessions et mots de passe générés restent en mémoire ; le rapport ne les enregistre pas. Il indique le préfixe aléatoire des comptes pour pouvoir les identifier. Si une inscription est interrompue, il est possible que le compte ait été créé sans que la réponse ait été reçue ; le rapport compte ces cas comme incertains.
- À l'arrêt, certaines parties de test peuvent rester en cours. Les soldes de ces comptes sont fictifs. Le test ne vérifie pas directement l'intégrité de la base et ne mesure pas le rendu ou la fluidité graphique.

## Installation

1. Installer Node.js 20 ou une version plus récente depuis son site officiel, puis vérifier avec `node --version` dans le terminal.
2. Télécharger le fichier `test-charge.cjs` et le placer dans le dossier Téléchargements.
3. Ouvrir un terminal : PowerShell sur Windows, Terminal sur macOS ou Linux. Aller dans le dossier Téléchargements :

   **Windows PowerShell :** `cd $HOME\Downloads`

   **macOS / Linux :** `cd ~/Downloads`

   Si le dossier a un autre nom, ouvrir le dossier où le fichier a été enregistré.

## Commencer petit

Cette commande teste d'abord 10, puis 25 sessions actives pendant 60 secondes par palier. Elle crée jusqu'à 25 comptes sur le site réel :

```sh
node test-charge.cjs --url https://skyjet-six.vercel.app --paliers 10,25 --duree 60 --confirmer
```

`--confirmer` est obligatoire : ne le mettre qu'après avoir pris connaissance des effets ci-dessus. Si le site ralentit ou si les tableaux de bord montrent un problème, arrêter avec **Ctrl+C**. Le programme s'arrête aussi automatiquement si au moins 10 % des 20 à 50 dernières requêtes subissent une erreur réseau, un dépassement de délai, une réponse 429, 5xx ou une autre erreur HTTP inattendue. Les réponses 409 sont affichées séparément mais ne provoquent pas cet arrêt : elles peuvent notamment indiquer un changement de manche.

## Monter jusqu'à 1 000

Seulement après un premier test satisfaisant et en surveillant le site :

```sh
node test-charge.cjs --url https://skyjet-six.vercel.app --paliers 10,25,50,100,250,500,1000 --duree 60 --confirmer
```

Cette seconde commande lance **un nouveau test** : elle crée jusqu'à 1 000 nouveaux comptes, en plus de ceux du premier test. Chaque palier conserve les sessions des paliers précédents. La moitié joue à SkyJet et l'autre moitié à Chicken ; les joueurs agissent en continu, sans attendre qu'une étape soit finie pour tous les autres. L'inscription est limitée à quatre comptes simultanément, donc la montée peut prendre plusieurs minutes.

## Lire le résultat

Un fichier `rapport-charge-....json` est écrit dans le dossier courant à la fin ou après Ctrl+C. Il contient notamment :

- le nombre de comptes confirmés et les éventuelles inscriptions au résultat incertain ;
- par palier et par jeu, le nombre de requêtes, leurs codes et les temps de réponse : `p95_ms` signifie que 95 % des requêtes mesurées ont répondu en ce temps ou moins ;
- le motif d'arrêt et si chaque palier s'est terminé.

Un palier indiqué « terminé » ne prouve pas à lui seul que le site est fiable : vérifier les codes de réponse, les délais et les tableaux de bord. Les requêtes 409 `INVALID_ROUND` sont des mises refusées car la manche a changé. Les erreurs réseau peuvent aussi venir de l'ordinateur ou de sa connexion. Une action interrompue ou dont la réponse a été perdue peut avoir été acceptée par le serveur ; elle n'est pas répétée par le script.

Le rapport peut être envoyé pour analyse. Il ne contient ni mots de passe, ni cookies de connexion. Il ne remplace pas les métriques de consommation de Vercel et Neon.
