# Guide de style : Conquête

**Direction** : un petit monde en pixel art, coloré et vivant, posé sur du parchemin. Une couleur = un camp ; l'interface reste neutre (parchemin, encre, nuit) pour ne jamais concurrencer les camps.

Tout est dessiné par le code, sans fichier image. Source unique des couleurs : `src/theme.ts` (le canvas lit les constantes, le CSS lit les variables `--*` posées par `applyTheme()`).

## Une seule grille

- En bataille, un pixel d'art vaut `PX = 0,5` unité du monde. Sur les cartes de campagne et du Monde, `RES = 3` pixels d'art par unité.
- Rien ne se pose entre deux pixels et rien n'est lissé : sprites, chiffres, terrain et particules partagent la grille.
- Les effectifs utilisent des chiffres dessinés à la main (`digits.ts`) : dans la police pixel, le 2 et le 8 se confondaient.

## Terrain (`terrain.ts`)

- Le sol est peint pixel par pixel : côtes déformées par un bruit, trame à la place des dégradés, falaise sous les côtes sud, eau peu profonde, écume animée.
- Une province prise se remplit comme une vague partie de l'attaquant.
- Le décor (arbres, collines, sommets, roseaux, pierres levées) dépend de la région. Les plus grands sont placés d'abord, jamais sous un bâtiment ni sous un nom.
- Les interstices entre polygones sont recousus (`sew`), sinon une falaise apparaît en pleine terre.

## Unités et bâtiments (`sprites.ts`)

- Contour encre ajouté automatiquement autour de chaque sprite.
- Bâtiment selon la capacité : hutte, bourg, château. Garnison sur une plaque à la couleur du camp, avec une jauge.
- Les troupes marchent en colonne derrière un porte-étendard. Cavaliers, arbalétriers et canon apparaissent avec l'époque.

## Couleurs de camp (`OWNER`)

| Camp | Terre | Plaque | Blanc sur plaque |
|---|---|---|---|
| Joueur (bleu) | `#5aa2ff` | `#1c4fb4` | 7,4 |
| Rouge | `#ff7a66` | `#a8281f` | 7,0 |
| Ambre | `#ffc857` | `#a86400` | 4,7 |
| Violet | `#c48cf2` | `#62289a` | 9,2 |
| Sans maître, en bataille | `#b9d08b` | plaque claire, chiffres encre | — |
| Sans maître, en campagne | `#e2d8bd` | plaque claire, chiffres encre | — |

Les rapports de contraste sont calculés selon WCAG ; 4,5 est le seuil pour un texte courant.

## Interface

- Panneaux en parchemin, coins entaillés d'un pixel, contour encre, ombre portée pleine. Aucun arrondi, aucun flou.
- Bouton vert : l'action principale. Bleu : avancer ou revenir. Doré : dépenser. Rouge : remplacer ou perdre.
- **Lilita One** pour les titres et boutons, **Fredoka** pour le texte, **Pixelify Sans** pour les mots dans la bataille. Les trois sont embarquées.
- Icônes en pixel art (`icons.ts`), posées dans la page par `data-icon`.

## Mouvement et son

- Chaque geste a une réponse : un son, un mouvement, une vibration courte sur téléphone. Les trois se coupent dans les réglages.
- Un assaut secoue le bâtiment et projette des éclats aux couleurs de l'attaquant ; une prise lève un anneau, un mot et une vague de couleur.
- Bruitages et musique sont synthétisés. Rien ne sonne avant le premier toucher, tout se tait en arrière-plan.
- `prefers-reduced-motion` coupe les confettis et les transitions.

## Mise en page

- Portrait : carte en haut, commandes en bas. Large (≥ 560 px et paysage) : commandes dans une colonne à droite, et les cartes de bataille se couchent, joueur à gauche.
- La carte se cadre sur la terre réelle, pas sur un rectangle théorique, et se recadre seule quand un panneau change de taille.

## Textes

- Tutoiement partout en français. Une phrase par idée, le verbe d'abord.
- Une chance ou une difficulté ne se lit jamais par la couleur seule : toujours un nombre, des points ou un mot.
- En français, la ponctuation double reste collée au mot (`tight`).

## Références

Les captures de State.io fournies par Paul ont servi de référence d'**usages** (barre de répartition, piste de niveaux, écran de fin), jamais d'assets. Publicités, gemmes, boutique, packs et niveau global n'ont pas été repris.

## Limites connues

- Les camps ne se distinguent que par la couleur. Un emblème par camp reste à faire pour les joueurs daltoniens.
- Le plateau (canvas) n'est pas exposé aux lecteurs d'écran.
