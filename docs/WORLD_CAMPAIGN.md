# Campagne Monde : décisions et interfaces

Mode distinct de la campagne France : code dans `src/world/`, données dans `src/data/world/`, sauvegarde séparée.
Rien n'est partagé avec `src/campaign/`. Le moteur de bataille (`src/engine/`) est commun.

Statuts : **VALIDÉ** (choix du créateur), **PROPOSÉ** (valeur par défaut, à réviser), **ABSTRACTION** (convention de jeu, sans valeur historique).

## Décisions

| Sujet | Décision | Statut |
|---|---|---|
| Style des batailles | pixel art actuel (`cb8c5d7`) conservé | VALIDÉ (15 nov. 2026) |
| Premier théâtre | Europe de l'Ouest, 3000 av. J.-C., 28 régions | VALIDÉ |
| Bataille dès la tranche 1 | oui, avec les troupes actuelles du moteur | VALIDÉ |
| Calendrier | 50 / 25 / 10 / 5 / 2 / 1 ans par tour selon la période ; jamais lié à la conquête | VALIDÉ pour le principe, PROPOSÉ pour les valeurs |
| Chance de victoire | un pourcentage tiré du rapport de forces (voir plus bas) | VALIDÉ (remplace la proposition « trois classes sans pourcentage ») |
| Troupes d'une attaque | prélevées sur tout le territoire, le joueur choisit combien | VALIDÉ |
| Noms des régions | toponymes géographiques actuels, simples repères | ABSTRACTION |
| Sociétés | « Peuple · région d'origine » et « Communautés locales » ; aucune société historique | ABSTRACTION |
| Troupes, capacité, croissance | chiffres d'équilibrage ; ni effectifs réels ni types d'unités | ABSTRACTION |

## Chance de victoire

`ratio = (troupes envoyées × puissance de l'attaquant) / (défenseurs × puissance du défenseur)`
`chance = ratio^1,6 / (1 + ratio^1,6)`, bornée entre 5 % et 90 %.

À forces égales 50 %, à 2 contre 1 environ 75 %, à 10 contre 1 le plafond de 90 % (exemple du créateur : 250 contre 25).
C'est la probabilité réellement tirée par la résolution automatique : le pourcentage affiché n'est donc pas une estimation.
Une bataille **jouée** ne suit pas ce pourcentage : son issue dépend du joueur. Les deux camps y démarrent avec des
forces tirées du même ratio (`startingForces`).

La puissance (`powerOf`) vient de l'outillage : +15 % par niveau. C'est ainsi que l'« avancée » d'un peuple pèse sur ses chances.

## Règles en vigueur

- **Capacité** : `40 + 2,8 × √surface` troupes par région. Une société démarre à pleine capacité, une communauté locale à 30 % et plafonne à 50 %.
- **Croissance** : chaque tour, une région regagne 26 % de l'écart à sa capacité (6 % pour une communauté locale), moins si le territoire est vaste : `cohésion = 1 / (1 + 0,09 × (régions − 4))` au-delà de quatre. PROPOSÉ : la croissance est par tour, pas par année.
- **Surnombre** : une armée plus grosse que ce que la région nourrit perd 40 % de l'excédent par tour.
- **Fatigue** : les troupes qui ont combattu ne repartent pas avant le tour suivant.
- **Savoirs** (ABSTRACTION) : greniers (+15 % de capacité), outillage (+15 % de puissance), conseil (+7 points de croissance), six niveaux chacun, au prix de `6 + 5 × niveau`. Un peuple gagne `2 + ⌊1,5 × √régions⌋` points par tour. Les rivaux apprennent aussi.
- **Attaques contre le joueur** : elles s'annoncent et attendent sa réponse, jouer la défense ou résoudre avec la chance affichée. Sans réponse, elles se résolvent à la fin du tour.
- On n'attaque que les régions voisines. Une seule traversée maritime existe (Plaine du Nord ↔ sud de la Grande-Bretagne).
- Victoire : l'attaquant perd 50 à 100 % de l'effectif des défenseurs ; le reste occupe la région. Échec : il perd 50 à 90 % des troupes envoyées, les survivants rentrent.
- Les autres sociétés suivent les mêmes règles, avec deux attaques par tour au plus.
- Fin : victoire quand tout le théâtre est tenu, défaite sans région.

## Interfaces

- `calendar.ts` : années astronomiques en interne (pas d'année zéro à l'affichage), `nextYear`, `stepAt`, `formatYear`.
- `state.ts` : `WorldState` (versionné, graine du hasard incluse), `THEATRE`, `REGIONS`.
- `rules.ts` : `newWorld`, `winChance`, `playerAttack`, `endTurn`, `serialize` / `deserialize`.
- `battle.ts` : `BattleContext` (deux forces, une taille de terrain) → `LevelDef` du moteur. Le moteur ne connaît ni date ni société.
- `screen.ts` : l'écran, branché au jeu par `WorldHost` (`playBattle`, `show`, `layout`).
- Sauvegarde : clé `conquete.monde`, `version: 2`. Une sauvegarde `version: 1` est convertie (savoirs à zéro, aucune attaque en attente) ; toute autre version est refusée.

## Mesures

- **Durée** : un bot sans talent particulier gagne en 14 à 30 tours depuis l'Armorique, le Bassin parisien et le haut Danube (30 parties, 1 défaite) ; un bot plus adroit, en 13 à 21 tours (30 parties, aucune défaite). Environ 1,3 attaque par tour contre le joueur.
- **Chance affichée contre bataille jouée** : à rapport de forces égal (50 % affichés), des bots décidant toutes les 3,3 à 4 s gagnent 57 à 79 % des attaques et 31 à 48 % des défenses. Le handicap de l'adversaire (`foeHandicap`) suit le rapport de forces pour garder les deux proches. Un joueur rapide fera mieux que l'affichage.
- 300 tours simulés sans effectif négatif, fractionnaire ou hors capacité (test). Avancer avec ou sans sauvegarde donne la même histoire (test).

## Limites connues

- Aucune donnée historique n'est encore dans le jeu : ni sociétés, ni unités, ni techniques. Les rapports R1 et R2 n'ont pas de références utilisables (jetons internes sans URL).
- Pas d'économie au-delà des savoirs, ni d'exploration, de diplomatie, d'avance automatique de plusieurs tours.
- Le mode est probablement trop court : une partie se gagne vers 2000 av. J.-C., alors que le calendrier va jusqu'en 2026.
- La carte est une coupe rectangulaire : la péninsule italienne et l'Afrique du Nord sont hors théâtre.
