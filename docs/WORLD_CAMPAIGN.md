# Campagne Monde : décisions et interfaces

Mode distinct de la campagne France : code dans `src/world/`, données dans `src/data/world/`, sauvegarde séparée.
Rien n'est partagé avec `src/campaign/`. Le moteur de bataille (`src/engine/`) est commun.

Statuts : **VALIDÉ** (choix du créateur), **PROPOSÉ** (valeur par défaut, à réviser), **ABSTRACTION** (convention de jeu, sans valeur historique).

## Décisions

| Sujet | Décision | Statut |
|---|---|---|
| Style des batailles | pixel art actuel (`cb8c5d7`) conservé | VALIDÉ (15 nov. 2026) |
| Premier théâtre | Europe de l'Ouest, 3000 av. J.-C., 28 régions | VALIDÉ |
| Théâtre principal | monde entier, six continents, 133 régions naturelles ; l'Europe reste jouable | VALIDÉ pour le principe (« augmente les régions »), PROPOSÉ pour le découpage |
| Bataille dès la tranche 1 | oui, avec les troupes actuelles du moteur | VALIDÉ |
| Calendrier | six âges de dix tours : 200 / 150 / 80 / 50 / 12 / 10 ans par tour ; jamais lié à la conquête ; fin en 2026 | VALIDÉ pour le principe, PROPOSÉ pour les valeurs (remplace 50 / 25 / 10 / 5 / 2 / 1, soit 436 tours, dont personne ne voyait la fin) |
| Unités par âge | trois lignées, six rangs ; la date ouvre un rang à tous, le savoir le paie | VALIDÉ pour le principe, noms et dates ABSTRACTION |
| Alliances | trêve, puis alliance ; réponses prévisibles, jamais tirées au sort | VALIDÉ pour le principe, PROPOSÉ pour les chiffres |
| Chance de victoire | un pourcentage tiré du rapport de forces (voir plus bas) | VALIDÉ (remplace la proposition « trois classes sans pourcentage ») |
| Troupes | elles vivent dans une région ; le joueur les déplace, les regroupe et choisit d'où part une attaque | VALIDÉ (remplace « prélevées sur tout le territoire », jugé incompréhensible) |
| Traversées maritimes, climats dominants | hypothèses de carte, pas des routes ni des frontières attestées | ABSTRACTION |
| Noms des régions | toponymes géographiques actuels, simples repères | ABSTRACTION |
| Sociétés | « Peuple · région d'origine » et « Communautés locales » ; aucune société historique | ABSTRACTION |
| Troupes, capacité, croissance | chiffres d'équilibrage, pas des effectifs réels | ABSTRACTION |

## Chance de victoire

`ratio = (troupes envoyées + alliés) × attaque / ((défenseurs + alliés) × défense)`
`chance = ratio^1,6 / (1 + ratio^1,6)`, bornée entre 5 % et 90 %.

À forces égales 50 %, à 2 contre 1 environ 75 %, à 10 contre 1 le plafond de 90 % (exemple du créateur : 250 contre 25).
C'est la probabilité réellement tirée par la résolution automatique : le pourcentage affiché n'est donc pas une estimation.
Une bataille **jouée** ne suit pas ce pourcentage : son issue dépend du joueur. Les deux camps y démarrent avec des
forces tirées du même ratio (`startingForces`).

## Âges et unités (ABSTRACTION)

| Âge | Ouvre en | Infanterie | Montés | Tir et siège |
|---|---|---|---|---|
| Bronze | 3000 av. J.-C. | Lanciers | Éclaireurs | Archers |
| Fer | 1000 av. J.-C. | Épéistes | Cavaliers | Catapultes |
| Acier | 500 | Hommes en armure | Cavalerie lourde | Trébuchets |
| Poudre | 1300 | Mousquetaires | Cavalerie légère | Bombardes |
| Vapeur | 1800 | Fusiliers | Cavalerie de ligne | Canons |
| Moteur | 1920 | Infanterie moderne | Blindés | Obusiers |

Ces techniques ne sont apparues ni partout ni en même temps : les dates sont une convention de jeu, pas une affirmation historique.
Par rang au-delà du premier : infanterie +20 % de défense, tir et siège +20 % d'attaque, montés −9 % de pertes en attaque et +6 % de vitesse en bataille.
Un rang coûte `8 + 6 × rang` points de savoir. Les communautés locales gagnent 10 % de défense par âge.

## Accords

- **Trêve** (8 tours) : aucun des deux n'attaque l'autre. **Alliance** : en plus, chacun ajoute 30 % de ses troupes voisines de la cible aux combats de l'autre, en attaque comme en défense, sauf contre un peuple avec qui il a lui-même un accord.
- Une alliance commence par une trêve. Trois accords au plus pour le joueur, trêves et alliances confondues.
- Réponse d'un peuple : sa **disposition** = confiance (−100 à 100) + 15 si vous avez un ennemi commun + 8 si tu es au moins aussi étendu (−15 si tu es deux fois plus petit) − la crainte. Trêve à partir de 10, alliance à partir de 35. L'écran dit d'avance si la réponse est oui, et sinon pourquoi.
- Confiance : +18 par cadeau de 10 points de savoir (le peuple les reçoit vraiment), +2 par tour de trêve, +3 par tour d'alliance ; −25 si tu l'attaques, −40 si tu romps, −10 chez tous les autres.
- **Crainte** : au-delà de 45 % de l'objectif, elle monte et finit par refuser tout accord. Une ligue peut se former contre un peuple qui tient plus de 20 % des régions, joueur ou non.
- Un peuple voisin peut proposer un accord en fin de tour ; le joueur répond avant de continuer.

## Règles en vigueur

- **Capacité** : `40 + 2,8 × √surface` troupes par région. Une société démarre à une fois et demie sa capacité, une communauté locale à 50 % et plafonne à 90 %.
- **Croissance** : chaque tour, une région regagne 26 % de l'écart à sa capacité (6 % pour une communauté locale), moins si le territoire est vaste : `cohésion = 1 / (1 + k × (régions − 4))` au-delà de quatre, avec k = 0,09 en Europe et 0,16 sur la carte du monde. PROPOSÉ : la croissance est par tour, pas par année.
- **Surnombre** : une armée plus grosse que ce que la région nourrit perd 20 % de l'excédent par tour. Une armée regroupée tient donc quelques tours.
- **Déplacements** : des troupes vont d'une région du joueur à une autre, à toute distance, à travers ses terres. Elles arrivent tout de suite et se reposent jusqu'au tour suivant, comme après un combat.
- **Attaque** : seules les régions voisines de la cible frappent, ensemble ou non. Le jeu propose l'effectif qui donne 85 % de chances.
- **Flux** : un trajet répété à chaque fin de tour. Il envoie ce qui dépasse 25 % de la capacité de la région, avant que les autres peuples n'agissent. « Réserves au front » fait la même chose pour toutes les régions de l'arrière sans flux.
- **Continents** (monde) : un continent entier rapporte 3 points de savoir de plus par tour.
- **Savoirs** (ABSTRACTION) : trois lignées d'unités (voir plus haut), greniers (+15 % de capacité) et conseil (+7 points de croissance), six niveaux chacun. Greniers et conseil coûtent `6 + 5 × niveau`. Un peuple gagne `2 + ⌊1,5 × √régions⌋` points par tour. Les rivaux apprennent aussi.
- **Attaques contre le joueur** : elles s'annoncent et attendent sa réponse, jouer la défense ou résoudre avec la chance affichée. Deux au plus par tour. Sans réponse, elles se résolvent à la fin du tour.
- Victoire : l'attaquant perd 50 à 100 % de l'effectif des défenseurs ; le reste occupe la région. Échec : il perd 50 à 90 % des troupes envoyées, les survivants rentrent.
- Les autres sociétés suivent les mêmes règles, avec deux attaques par tour, plus une par tranche de huit régions, et font monter leurs réserves au front.
- Fin : victoire à 80 régions sur 133 dans le monde, à 28 sur 28 en Europe ; défaite sans région ; sinon, en 2026, le peuple le plus étendu l'emporte.

## Interfaces

- `calendar.ts` : années astronomiques en interne (pas d'année zéro à l'affichage), `nextYear`, `stepAt`, `formatYear`.
- `state.ts` : `WorldState` (versionné, graine du hasard incluse), `THEATRES`, `REGIONS` (toutes les régions des deux théâtres), `Forces`.
- `diplomacy.ts` : `propose`, `refusalOf`, `gift`, `breakPact`, `answer`, `supportOf`, `diplomacyTurn`.
- `rules.ts` : `newWorld`, `winChance`, `march`, `setFlow`, `plannedMoves`, `split`, `playerAttack`, `endTurn`, `serialize` / `deserialize`.
- `battle.ts` : `BattleContext` (deux forces, une taille de terrain) → `LevelDef` du moteur. Le moteur ne connaît ni date ni société.
- `render.ts` : la carte, en planches empilées dans `#world-map` (mer, sol, planisphère, repères, dessus), chacune un canvas que le navigateur déplace par `transform`. Une planche n'est repeinte que si sa clé change : partie (`version`), palier de grossissement, battement des vagues. Tout nouvel élément fixe va sur une planche existante ; ce qui bouge tout seul va sur celle du dessus, retirée quand elle est vide.
- `atlas.ts` : le planisphère politique montré vu de loin, à la place du sol.
- `markers.ts` : le repère d'une région (compte, maison, nom) : sa taille, sa place à chaque palier de grossissement, son dessin. `tones.ts` : la couleur des peuples et des accords.
- `screen.ts` : l'écran, branché au jeu par `WorldHost` (`battle`, `mode`, `layout`, `area`).
- Sauvegardes : `conquete.monde.entier` (monde) et `conquete.monde` (Europe, clé d'origine), `version: 4`. Les versions 1 à 3 sont converties. De la 3 à la 4 : l'outillage est remboursé en points de savoir, et chaque région nouvelle revient au peuple qui tenait la région connue la plus proche. Toute autre version est refusée.
- Cartes : `tools/build-globe.py` (monde) et `tools/build-world.py` (Europe), depuis Natural Earth.

## Mesures

- **Durée, monde** (bots, 3 ou 4 parties par ligne, donc un ordre de grandeur) :

| Bot | Résultat |
|---|---|
| bon joueur (+10 points de victoire, 6 attaques par tour), sans accord, quatre départs | gagne entre les tours 37 et 61, le plus souvent vers le tour 40 à 47 (âges de la poudre et de la vapeur) |
| joueur moyen (chance affichée, 3 attaques par tour), sans accord | atteint 2026 avec 33 à 70 régions, et gagne à l'étendue |
| bon joueur qui signe tous les accords possibles | moitié moins d'attaques subies, mais conquête bien plus lente : 2026 le plus souvent, deux défaites à l'étendue sur six |

- Premier contact avec un autre peuple : entre les tours 2 et 9. Un peu plus d'une attaque par tour contre le joueur.
- Un départ à une ou deux voisines (Islande) peut rester bloqué très longtemps : l'écran de choix le signale.
- **Durée, Europe** : le bon joueur gagne en 21 à 27 tours, à l'âge de l'acier. Il n'y voit donc que trois âges sur six.
- **Chance affichée contre bataille jouée** : à rapport de forces égal (50 % affichés), des bots décidant toutes les 3,3 à 4 s gagnent 57 à 79 % des attaques et 31 à 48 % des défenses. Le handicap de l'adversaire (`foeHandicap`) suit le rapport de forces pour garder les deux proches. Un joueur rapide fera mieux que l'affichage.
- 300 tours simulés sans effectif négatif, fractionnaire ou hors capacité (test). Avancer avec ou sans sauvegarde donne la même histoire (test).

## Limites connues

- Aucune donnée historique n'est encore dans le jeu : ni sociétés, ni techniques datées ; les unités sont des archétypes. Les rapports R1 et R2 n'ont pas de références utilisables (jetons internes sans URL).
- Pas d'économie au-delà des savoirs, ni d'exploration, ni d'avance automatique de plusieurs tours.
- Un bon joueur gagne souvent avant l'âge du moteur : les blindés se voient surtout dans les parties serrées.
- Les accords entre deux autres peuples ne s'affichent pas sur la carte ; seules les ligues sont annoncées dans la chronique.
- La carte d'Europe est une coupe rectangulaire : la péninsule italienne et l'Afrique du Nord sont hors théâtre.
- L'Antarctique et les petites îles sont absents de la carte du monde.
