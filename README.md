# Career Quest

Application web locale pour animer une séance d’insertion professionnelle en équipes : codes à usage individuel, missions minutées, choix de sujets, défi ATS, corrections de CV/lettre et boîte de réception recruteur.

## Sommaire

- [Résumé du jeu](#résumé-du-jeu)
- [Installation et lancement](#installation-et-lancement)
- [Accès de démonstration](#accès-de-démonstration)
- [Déroulement d’une séance](#déroulement-dune-séance)
- [Administration et données](#administration-et-données)
- [Tests et build](#tests-et-build)
- [Simplifications volontaires](#simplifications-volontaires)

## Résumé du jeu

**Career Quest** est un jeu d’équipe destiné à transformer un atelier de recherche d’emploi en défi collectif. Chaque groupe rejoint la séance avec un code d’accès unique et progresse à travers six missions, pilotées par l’animateur :

1. **Former son équipe** et choisir un nom.
2. **Réserver un sujet de PFE** avant les autres équipes.
3. **Réussir un défi ATS** en proposant des mots-clés pertinents et en évitant les leurres.
4. **Inspecter un CV** : trouver les lignes problématiques et proposer des corrections.
5. **Améliorer une lettre de motivation** en repérant les formulations faibles ou incorrectes.
6. **Envoyer sa candidature** par mail au recruteur, avec des PDF facultatifs.

Les équipes gagnent des points en participant et en corrigeant correctement les documents. Le temps est géré par le serveur ; des jokers peuvent fournir un indice contre des points, et les absences de l’application peuvent entraîner une pénalité selon les tolérances configurées. L’animateur peut suivre les groupes, mettre la séance en pause, noter les candidatures et ajuster un score. À la fin, les scores déterminent le classement et les badges.

**But du jeu :** travailler ensemble pour envoyer la candidature la plus convaincante avant la fin des missions, tout en cumulant le meilleur score.

## Installation et lancement

Prérequis : Node.js 20.19 ou plus récent et npm.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Le serveur API est sur `http://localhost:3000` et l’application sur `http://localhost:5173`. La commande `npm run dev` démarre les deux processus. Les tables et les contenus de démonstration sont créés automatiquement au premier démarrage.

Pour retrouver l’adresse IP locale de l’ordinateur animateur, exécutez `ipconfig` et repérez l’adresse IPv4 du Wi-Fi (par exemple `192.168.1.25`). Les participants ouvrent `http://192.168.1.25:5173` sur le même réseau. Autorisez Node.js sur le réseau privé dans le pare-feu Windows si nécessaire. Évitez les réseaux Wi-Fi invités qui isolent les appareils.

## Accès de démonstration

- Animateur : mot de passe initial `career2026` (variable `ADMIN_PASSWORD` dans `.env`).
- Pour préparer trois équipes de démonstration prédéfinies : arrêtez le serveur, exécutez `npm run seed`, puis redémarrez. Codes : `EQUIPE`, `FUTURE`, `TALENT`.
- Depuis l’administration, « Générer des codes » crée les codes destinés aux groupes réels. Chaque code comporte six caractères. Un code ne peut être utilisé que sur un appareil à la fois ; « Libérer » permet à l’animateur de réattribuer un code.

Changez `ADMIN_PASSWORD` avant toute séance réelle. `.env` n’est pas versionné. Les codes et les données persistent dans `data/career-quest.sqlite`.

## Déroulement d’une séance

1. L’animateur ouvre `/` puis l’onglet Animateur, génère les codes et les communique aux groupes.
2. Les équipes rejoignent la mission, définissent un nom unique et inscrivent leurs membres.
3. Dans le tableau de bord, l’animateur lance une mission, peut mettre en pause tous les timers, prolonger le temps, arrêter ou passer au niveau suivant. Les changements et le temps restant viennent du serveur.
4. Les groupes choisissent un sujet (réservation atomique), proposent des mots-clés, corrigent les lignes cliquables du CV/de la lettre et envoient leur mail.
5. Le tableau de bord permet de suivre les connexions, noter les mails, ajuster les scores, annuler un malus de focus, exporter le CSV et révéler le podium.

Les brouillons de mots-clés et de corrections sont synchronisés au plus tard toutes les cinq secondes. Socket.IO ne reçoit que l’état partagé ; les modifications des équipes utilisent l’API REST.

## Administration et données

- Contenu de départ : six missions, cinq sujets PFE, quinze mots-clés (dont trois leurres), un CV de six lignes/erreurs et une lettre de cinq lignes/erreurs.
- L’admin peut ajouter/supprimer des sujets et mots-clés, supprimer des erreurs, noter chaque candidature sur trois critères, réinitialiser une équipe et annuler des pénalités.
- Le mode démo ajoute cinq équipes `DEMO01` à `DEMO05`, avec des brouillons de mots-clés ; « Supprimer les démos » les retire.
- Les pièces jointes mail acceptées sont des PDF de 5 Mo maximum, avec vérification de signature PDF.
- Les tolérances de focus sont configurables dans `.env` : délai de grâce (5 s), première sortie gratuite, malus de sortie, malus par tranche de 10 s et plafond par niveau.

## Hébergement public avec Render

Le fichier `render.yaml` définit un service Node.js à Francfort, avec HTTPS fourni par Render et un disque persistant de 1 Go monté sur `/var/data`. Gardez une seule instance pour que toutes les équipes partagent le même état de jeu.

1. Importez les sources dans un dépôt Git privé. Téléversez uniquement le code, les assets du jeu et les fichiers de configuration. Laissez `.env`, `data/` et `uploads/` en local.
2. Dans le tableau de bord Render, choisissez **New → Blueprint**, connectez le dépôt et sélectionnez la branche qui contient `render.yaml`.
3. Saisissez `ADMIN_PASSWORD` dans Render avec un mot de passe unique d’au moins 12 caractères, puis validez le service Starter et son disque.
4. Une fois le service démarré, ouvrez `/healthz` sur l’adresse HTTPS fournie par Render. Connectez-vous à `/admin`, générez les codes d’équipe et faites un essai sur deux appareils avant de partager le lien.

La première mise en ligne initialise les offres et les exercices. Elle démarre avec une base vierge et les codes se créent depuis l’administration. Les déploiements automatiques sont désactivés afin que l’animateur puisse déployer entre les séances.

## Tests et build

```powershell
npm test
npm run build
```

## Simplifications volontaires

- Le logo d’équipe, l’éditeur visuel riche de CV, les vues côte à côte avant/après et les corrections ajoutées par « vol d’erreur » ne sont pas inclus ; le CV et la lettre de démonstration sont présentés sous forme de lignes textuelles.
- Les erreurs sont préchargées, ajoutables et supprimables depuis l’interface ; l’édition des formulations de correction existantes passe par l’API/la base plutôt que par un éditeur complet.
- Les jokers sont actifs et limités à deux par niveau ; l’option de vol d’erreur, le mini-niveau surprise, les curseurs visuels de notation, les confettis et les retours du recruteur IA ne sont pas implémentés.
- Aucun envoi SMTP ou appel IA n’est activé. Les mails restent dans la boîte de réception locale. Le mot de passe admin est partagé par la séance et il n’y a pas de rôles multiples.
- Le mode démo crée cinq groupes, des brouillons, des mails et un événement de focus ; il n’embarque pas de navigateur robotisé ni de parcours automatique complet.
- Le navigateur détecte les changements de focus mais ne peut pas empêcher l’usage d’autres applications. Les appareils doivent rester connectés au réseau local de l’animateur.
- Le contrôle « interdire le copier-coller » n’est pas appliqué côté navigateur : il est contournable et pourrait gêner l’accessibilité.
- Le bouton de révélation attribue les badges simples (mots-clés, meilleur CV, sans faute, rapidité et fair-play) ; l’animation est une révélation séquencée plutôt qu’un moteur de confettis.
