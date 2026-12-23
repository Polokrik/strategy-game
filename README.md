# Conquête

*English version below.*

Un jeu de conquête en temps réel, au doigt ou à la souris, en pixel art, en français et en anglais. On glisse d'un territoire à l'autre pour envoyer la moitié de ses troupes ; le plus grand nombre l'emporte. Pas de pub, pas d'achat, pas de compte, aucun appel réseau.

## Jouer

**Le plus simple : ouvrir `Conquete.html`** d'un double-clic. Tout le jeu est dans ce fichier : ni Node, ni installation, ni réseau.

Sous Windows, `jouer.bat` installe au premier lancement puis ouvre le jeu ; `mettre-a-jour.bat` récupère la dernière version (`git pull`) puis le lance. Ces deux-là demandent Node.js.

## Les gestes

- **Glisser** d'un de tes territoires vers une cible : la moitié des troupes part. Les pions dorés montrent la route, l'étiquette compare ce qui arrive à ce qui attend.
- **Balayer** plusieurs de tes territoires avant de finir sur la cible : ils partent tous ensemble.
- Plusieurs doigts peuvent donner des ordres en même temps.
- **Pause** : le temps s'arrête et tu dessines ton plan. Glisse de territoire en territoire : la colonne ramasse les troupes en route. Un assaut part une fois ; un flux repart sans cesse. Deux assauts sur la même cible arrivent ensemble. Trois pauses stratégiques par bataille ; une pause où tu ne traces rien ne compte pas.
- **Renforts auto** : active-les, puis touche les territoires qui enverront leurs troupes au front tout seuls.
- Deux troupes ennemies sur la même route se percutent : la plus grosse passe, diminuée.

## Les trois onglets

- **Jouer** : une échelle de niveaux sans fin. Six leçons, puis des cartes générées, une forteresse tous les cinq niveaux, trois étoiles par niveau. Les pièces gagnées achètent des améliorations permanentes. S'y ajoute un **défi du jour**, la même carte pour tout le monde, avec série de jours et résultat à partager.
- **Campagne** : l'histoire de France, au tour par tour, sur 26 provinces. Les attaques adverses sont annoncées ; à chaque tour tu attaques, tu défends ou tu passes. L'or paie forteresses, cases de renfort et mercenaires. Trois scénarios, cinq difficultés, une sauvegarde par scénario.
- **Monde** : la planète entière à partir de 3000 av. J.-C., 133 régions, onze autres peuples et six âges, des lanciers aux blindés (ou l'Europe de l'Ouest, 28 régions). Tu fais glisser tes troupes d'une région à l'autre, tu les regroupes, tu traces des flux qui repartent à chaque tour. Tu signes des trêves et des alliances. La chance affichée vient du rapport de forces, et tu joues la bataille ou tu la résous.

Le bouton **Armée** se trouve là où elle se bat : dans l'onglet Jouer (payé en pièces, pour toujours) et sur la carte de campagne (payé avec l'or de la partie, jusqu'à sa fin).

Les améliorations permanentes ne servent que dans l'échelle de niveaux : ni le défi du jour ni les campagnes n'en tiennent compte.

## Développer

```bash
npm install
npm run dev            # http://localhost:5173, ouvrable depuis un téléphone du même réseau
npm test
npm run build          # version web, dans dist/ (installable, jouable hors ligne)
npm run build:single   # régénère Conquete.html : à refaire à chaque changement du jeu
```

| Dossier | Rôle |
|---|---|
| `src/engine/` | moteur de bataille pur : règles, IA, cartes générées, leçons |
| `src/arcade/` | échelle de niveaux, défi du jour, pièces et améliorations |
| `src/campaign/` | campagne France : règles, données, textes, carte, écran |
| `src/world/` | campagne Monde : calendrier, règles, carte, écran |
| `src/i18n/` | dictionnaires français et anglais |
| `src/battle.ts` | l'écran de bataille : gestes, pause, vitesse, renforts |
| `src/terrain.ts`, `sprites.ts`, `sea.ts`, `fx.ts`, `digits.ts`, `render.ts` | le rendu pixel art, entièrement dessiné par le code |
| `src/audio.ts`, `tunes.ts` | bruitages et musique, entièrement synthétisés |
| `src/main.ts` | le chef d'orchestre : modes, cadrage, menus, boucle |
| `dev/` | planche de contrôle des sprites, fabrique des icônes |

Pour ajouter un texte : une clé dans `src/i18n/fr.ts` et la même dans `en.ts`. TypeScript et les tests refusent une clé, un trou ou une traduction oubliés.

Documents : `DESIGN.md` (décisions et mesures), `docs/STYLE.md` (direction artistique), `docs/WORLD_CAMPAIGN.md`, `docs/WORLD_ROADMAP.md`, `docs/HISTORICAL_DATA_POLICY.md`.

## Limites connues

- L'équilibrage est mesuré avec des bots. Seul le jeu réel tranche.
- Les dates et notes historiques de la campagne (`src/campaign/france.ts`) n'ont pas été vérifiées. Le mode Monde ne contient aucune donnée historique : ses âges et ses unités sont une convention de jeu.
- Les camps se distinguent par leur couleur seulement.

---

# Conquête (English)

A real-time conquest game for finger or mouse, in pixel art, in French and English. Drag from one territory to another to send half its troops; the bigger number wins. No ads, no purchases, no account, no network calls.

**Easiest way to play: open `Conquete.html`** with a double-click. The whole game is in that one file. The language follows your browser and can be changed in the settings.

- **Drag** from your territory to a target. **Sweep** across several of your territories first to send them all together.
- **Play**: an endless ladder of levels with three stars each, a stronghold every five levels, and a daily challenge that is the same for everyone.
- **Campaign**: turn-based history of France on 26 provinces. Enemy attacks are announced a turn ahead.
- **World**: Western Europe from 3000 BC. Choose how many troops to send, then play the battle or resolve it at the odds shown.
- **Army**: permanent upgrades for the ladder, and the units your campaign unlocks.

To develop: `npm install`, `npm run dev`, `npm test`, `npm run build`, `npm run build:single`. The rest of the documentation is in French.
