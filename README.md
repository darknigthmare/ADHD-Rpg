# NeuroQuest

Application web statique RPG/TDA(H) pour transformer les taches, routines, repos et recompenses en experience ludique.

## Deploiement Vercel

- Framework preset: `Other`
- Build command: laisser vide
- Output directory: `.`

Le fichier principal est `index.html`.

## Structure actuelle

- `index.html` : interface et logique applicative encore consolidee.
- `assets/css/app.css` : styles de l'application.
- `assets/` : sprites, decors, objets et autres medias.
- `api/` : configuration serveur exposee a Vercel.
- `docs/audits/` : captures et rapports des passes de qualite.

Le decoupage de `index.html` se fait progressivement pour limiter les regressions. Les prochaines extractions JavaScript doivent suivre les domaines fonctionnels : sauvegarde, audio, quetes/planner, bataille, puis equipe/cloud.

## Rendu temps reel de l'arene

`js/neuroquest-sky.js` dessine le decor de l'arene en WebGL2, sans dependance :

- ciel, soleil et phase de lune calcules depuis l'heure locale ; nuages volumetriques raymarches ;
- meteo continue et deterministe (pluie, neige, brouillard, orage, sol mouille), uniquement en exterieur ;
- lumiere indirecte et reflets des salles estimes depuis les mipmaps du decor ;
- textures chargees a l'usage, trois niveaux de qualite choisis selon la fluidite, pause hors ecran.

Le mode calme, un navigateur sans WebGL2 ou l'ouverture en `file://` gardent le decor CSS. La reduction des animations affiche une image fixe.
Pour previsualiser, dans la console : `NeuroQuestSky.override = { date: new Date(2026, 5, 21, 19, 30), weather: { rain: 1, wetness: 1, cover: 1 } }`.

Apres l'ajout d'un sprite ou d'un decor, lancer `python3 tools/build_scene_assets.py` (Pillow et NumPy) pour regenerer les LOD et les masques de ciel.

## Principe de progression

Les XP et les PO recompensent une action accomplie : quete, sous-tache, Focus Raid ou haut fait. Laisser l'application ouverte ne genere pas de progression. Le repos au camp peut seulement recuperer des PV et preparer le bonus de repos.

## Comptes utilisateur avec Supabase

1. Creer un projet sur Supabase.
2. Dans Vercel, ajouter les variables d'environnement :
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. L'app les lit automatiquement via `/api/supabase-config`.
4. Dans Supabase, aller dans `SQL Editor` et executer le fichier `supabase-social.sql`.
   Il configure la sauvegarde, les profils publics, les invitations atomiques, les amities, les droits Data API et les politiques RLS.

5. Dans `Authentication > URL Configuration`, ajouter l'URL Vercel du site dans les URLs autorisees.

La sauvegarde locale reste active en secours. Quand un utilisateur est connecte, NeuroQuest synchronise aussi la sauvegarde dans `save_states`. La cle locale actuelle est `neuroquest_state_v2`; l'ancienne sauvegarde `questlog_rpg_state` est migree automatiquement.

## Verification locale

Avant un deploiement, lancer :

```powershell
node tools/check-app.mjs
node tools/test-sky.mjs
```

Ce controle verifie la syntaxe JavaScript, les identifiants HTML uniques et les references vers les assets locaux.
