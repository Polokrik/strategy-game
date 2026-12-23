# Campagne Monde : jalons

| Tranche | Contenu | État |
|---|---|---|
| 0 | Audit du dépôt, comparaison visuelle avant/après pixel art, décisions | fait (15 nov. 2026) |
| 1 | Onglet Monde, théâtre de 28 régions, calendrier variable, choix du départ, attaque jouée ou automatique, autres sociétés, zoom, sauvegarde versionnée | **fait** |
| 2 | Savoirs (greniers, outillage, conseil), la puissance cesse de valoir 1 | **fait** (déc. 2026) ; l'économie détaillée reste à valider |
| 3 | Attaques adverses annoncées et défense jouée ; calibrage de la bataille jouée contre la chance affichée | **fait** (déc. 2026), calibré avec des bots |
| 4 | Carte du monde entier (64 régions, six continents), troupes déplacées à la main, flux répétés, réserves au front | **fait** (23 déc. 2026) |
| 5 | 133 régions, six âges, unités qui évoluent, trêves et alliances, fin en 2026 | **fait** (23 déc. 2026) |
| 6 | Avance de N tours ou jusqu'à un événement | à valider |
| 7 | Données historiques sourcées (voir HISTORICAL_DATA_POLICY.md), navigation | à valider |

## Tests en place

`src/world/world.test.ts`, dont : déplacements, flux, réserves et attaques groupées ; calendrier (seuils, pas d'année zéro, six âges de dix tours jusqu'en 2026), carte (voisinages réciproques, d'un seul tenant, aucun nom d'État), chances (symétrie, bornes, tirage conforme à l'affichage sur 400 parties), partie (départ, attaques, 300 tours sans incohérence, reproductibilité avec sauvegarde, conversion des sauvegardes v1, v2 et v3 ; unités et accords, refus d'une version inconnue).

## À mesurer avant la suite

- La durée d'une partie en minutes, avec un vrai joueur : les mesures ne sont qu'en tours, et avec des bots.
- L'usage réel des accords : le joueur en signe-t-il, ou les ignore-t-il ?
