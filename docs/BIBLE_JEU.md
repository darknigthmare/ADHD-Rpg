# NeuroQuest — Bible de l'expérience RPG

Révision du 13 décembre 2026. Dépôt : `darknigthmare/ADHD-Rpg`.

## 1. Intention et provenance

NeuroQuest transforme les tâches, routines, repos et récompenses en une expérience RPG. Les conversations du 18 juin 2026 relient les petites tâches à l'expérience gagnée et les grands projets à des combats de boss, avec une progression visible. L'utilisateur demande des monstres plus travaillés, notamment dans un style JRPG rétro, ainsi que des thèmes horreur zombie, cyberpunk, science-fiction et film noir.

Cette bible formalise la dimension ludique de l'application et le contrat du [README](../README.md). Elle décrit une expérience d'organisation et de jeu ; elle ne lui attribue pas une efficacité médicale. Les règles retrouvées et celles du dépôt priment sur les pistes de production formulées ici. Aucun test de gameplay supplémentaire n'a été exécuté pour cette rédaction.

## 2. Promesse et piliers

**Faire une action réelle, voir son aventure avancer.** Une tâche doit devenir plus claire et son accomplissement plus tangible, sans obliger à gérer un second travail de saisie complexe.

- **Action récompensée :** l'expérience et l'or proviennent d'une action accomplie.
- **Projets découpables :** une grande quête peut devenir une série de sous-tâches compréhensibles.
- **Retour immédiat :** progression, dégâts ou récompense expriment ce qui vient d'être fait.
- **Repos identifiable :** le camp est un espace de récupération, pas une source passive de progression.
- **Univers choisi :** le thème du joueur donne un langage visuel cohérent aux ennemis et au parcours.

## 3. Boucles de jeu

La boucle courte est : choisir une action réalisable → la préparer → l'accomplir → la valider → recevoir son retour RPG → choisir la prochaine étape ou le repos. Le jeu doit relier le résultat à la tâche précise, avec un historique permettant de comprendre les gains.

La boucle d'un grand projet se compose de sous-tâches et d'étapes. Le boss sert de représentation de cet effort cumulé. Son intérêt vient de la décomposition et du retour de progression ; un combat abstrait répété sans lien avec les tâches ne doit pas devenir la manière principale de progresser.

## 4. Contrat de progression

Le README fixe une règle centrale : **les XP et les PO récompensent une quête, une sous-tâche, un Focus Raid ou un haut fait accompli. Laisser l'application ouverte ne génère pas de progression.** Le camp peut récupérer des PV et préparer un bonus de repos.

| Élément | Rôle | Condition de cohérence |
| --- | --- | --- |
| Quête | Représenter une action ou un projet | Intitulé et résultat attendu restent lisibles |
| Sous-tâche | Rendre une étape abordable | Sa validation ne double pas la récompense déjà attribuée |
| Focus Raid | Encadrer une session d'attention | La fin et le gain correspondent à une session effective |
| Monstre/boss | Donner forme au défi | Son thème et sa difficulté restent cohérents avec la quête |
| XP, niveau, PO | Rendre les acquis visibles | Un événement ne les accorde qu'une fois |
| Camp | Récupérer et préparer la suite | Le repos reste distinct d'une quête accomplie |

Les coefficients, seuils et tarifs doivent être réglés dans les données du jeu. Cette bible ne crée pas une nouvelle formule incompatible avec les profils enregistrés.

## 5. Monde, thèmes et bestiaire

La demande artistique couvre un médiéval JRPG rétro inspiré de la période Final Fantasy I/II/III, une horreur de zombies, un cyberpunk, une science-fiction biomorphe et un film noir de mafia d'époque. Ces directions doivent se traduire en silhouettes, matériaux, ennemis et décors propres à chaque thème.

Le bestiaire accompagne les niveaux de difficulté. Un ennemi trivial, un adversaire intermédiaire et un boss doivent être reconnaissables au-delà d'un simple changement de couleur. Les éléments d'attente, de distraction et de concentration doivent appartenir au même univers visuel. Les noms et concepts de chaque thème restent dans leur catalogue ; les mécaniques de tâche restent communes.

## 6. Équipement, récompenses et objectifs durables

Les récompenses soutiennent le retour vers l'aventure : progression du personnage, objectifs, hauts faits et achats lorsque le système du dépôt les propose. Leur rôle doit être expliqué avant la dépense. Une récompense acquise ne doit pas disparaître lors d'un changement de thème.

Critère de conception proposé : une période d'absence doit permettre de reprendre avec un objectif clair. Les routines et les repos doivent pouvoir être relus et réorganisés sans imposer une spirale de pénalités. Ce critère est une orientation de qualité, pas une nouvelle mécanique annoncée comme intégrée.

## 7. Interface et parcours

L'écran principal doit répondre à trois questions : quelle action choisir, quelle progression est déjà acquise, et comment reprendre ou se reposer. Les informations de quête, le planner, le combat et l'équipe sont des domaines distincts mais reliés.

Le retour de validation associe texte et visuel. Les animations de gain doivent être brèves et ne pas empêcher de continuer à naviguer. Les tâches longues, les répétitions et les sous-tâches doivent rester distinguables. Une action de suppression ou de nouvelle partie doit être séparée d'une simple navigation.

## 8. Son, accessibilité et présentation

Les sons soutiennent le début d'une session, la réussite, les gains et le repos. Le sens d'un résultat doit rester visible lorsque le son est coupé. Contraste, taille des contrôles et lecture sur petit écran font partie de la qualité du parcours.

Les sprites doivent respecter le thème choisi et conserver une lisibilité à petite taille. Une illustration plus détaillée ne doit pas rendre le monstre ou sa réaction moins reconnaissable. Le style énergique de progression peut coexister avec un camp plus calme.

## 9. Profil local et relations

Le dépôt décrit une sauvegarde locale active et une synchronisation optionnelle avec un compte. Le profil courant utilise `neuroquest_state_v2` et prévoit une migration de l'ancien `questlog_rpg_state`. Quêtes, sous-tâches, récompenses et progression doivent traverser cette migration sans attribution répétée.

Les profils publics, invitations et amitiés décrits dans le projet ont un rôle social distinct des tâches personnelles. Une action de synchronisation ou de partage doit afficher clairement ce qu'elle concerne. Le jeu reste capable de conserver une progression locale.

## 10. Production et recette

La recette de référence est : créer une quête avec sous-tâches → terminer une étape → vérifier le gain unique → effectuer un Focus Raid → se reposer sans générer d'XP passive → recharger → retrouver les mêmes acquis. Tester aussi le changement de thème, un import ancien et une reconnexion.

Priorités proposées : fiabiliser la lecture des récompenses ; améliorer les sprites de chaque thème ; rendre la reprise de projet plus claire ; contrôler la navigation tactile ; poursuivre le découpage des domaines sauvegarde/audio/quêtes/combat/équipe sans altérer la progression.

## 11. Sources

- Conversations du 18 juin 2026 : tâches transformées en quêtes, progression visible et thèmes de bestiaire.
- [README et règles de progression](../README.md).
- [Audit de cohérence du dépôt](audits/coherence-2026-07-10/README.md).

Les prochaines décisions de conception doivent préciser leur effet sur les actions réelles, les récompenses et les sauvegardes. Une fonction décrite comme cible reste séparée de son état de réalisation.
