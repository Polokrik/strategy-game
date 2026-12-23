import { type Arcade, UP_ICONS } from "./arcade/screen";
import { sfx } from "./audio";
import { ARTILLERY_ATTACK, CAVALRY_SPEED, CROSSBOW_DEFENSE, ERAS } from "./campaign/state";
import { type Key, decimal, percent, t } from "./i18n";
import { icon, imageOf } from "./icons";
import { type Sprite, cannon, minion, rider, shield } from "./sprites";
import { OWNER } from "./theme";
import { $, el, label } from "./ui";
import { pips } from "./world/screen";

/** L'onglet Armée : améliorations permanentes de l'échelle, puis unités débloquées par les campagnes de France. */

interface Unit {
  id: "infantry" | "cavalry" | "crossbow" | "artillery";
  /** provinces à atteindre dans la campagne ; 0 : disponible d'office */
  from: number;
  stat: Key;
  value: number;
  sprite: () => Sprite;
}
const UNITS: readonly Unit[] = [
  { id: "infantry", from: 0, stat: "stat.speed", value: 1, sprite: () => minion(OWNER[1], 0) },
  { id: "cavalry", from: ERAS[1].from, stat: "stat.speed", value: CAVALRY_SPEED, sprite: () => rider(OWNER[1], 0) },
  { id: "crossbow", from: ERAS[2].from, stat: "stat.defense", value: CROSSBOW_DEFENSE, sprite: () => shield(OWNER[1]) },
  { id: "artillery", from: ERAS[3].from, stat: "stat.attack", value: ARTILLERY_ATTACK, sprite: () => cannon(OWNER[1]) },
];
let picked: Unit["id"] = "infantry";

export function renderArmy(arcade: Arcade, campaign: { name: string; reach: number | null }, refresh: () => void): void {
  $("coins-n").textContent = String(arcade.coins());
  $("up-list").replaceChildren(
    ...arcade.upgrades().map((u) => {
      const b = el("button", "btn btn-gold");
      if (u.cost === null) label(b, t("common.max"));
      else b.append(icon("coin", 2), String(u.cost));
      b.disabled = !u.can;
      b.setAttribute("aria-label", `${t(`up.${u.id}`)} : ${u.cost ?? t("up.owned")}`);
      b.addEventListener("click", () => {
        if (!arcade.buy(u.id)) return;
        sfx("build");
        refresh();
      });
      const total = u.id === "garrison" ? `+${u.step * u.level}` : `+${percent(Math.round(u.step * u.level * 100))}`;
      return el("li", "", icon(UP_ICONS[u.id], 3), el("div", "mtext", t(`up.${u.id}`), el("small", "", `${total} ${t(`up.${u.id}.desc`)}`), pips(u.level, u.max)), b);
    }),
  );

  const reach = campaign.reach ?? 0;
  $("sq-camp").textContent = campaign.reach === null ? t("unit.none", { campaign: campaign.name }) : t("unit.scope", { campaign: campaign.name, n: reach });
  $("sq-grid").replaceChildren(
    ...UNITS.map((u) => {
      const open = reach >= u.from;
      const b = el("button", `unit${open ? "" : " locked"}`, imageOf(u.sprite(), 4, `unit-${u.id}`), el("span", "nm", open ? t(`unit.${u.id}`) : t("unit.locked", { n: u.from })));
      if (!open) b.append(icon("lock", 2));
      b.setAttribute("aria-pressed", String(u.id === picked));
      b.addEventListener("click", () => {
        picked = u.id;
        sfx("click");
        refresh();
      });
      return b;
    }),
  );
  const u = UNITS.find((x) => x.id === picked)!;
  const open = reach >= u.from;
  $("sq-detail").replaceChildren(
    el("p", "", open ? t(`unit.${u.id}.desc`) : t("unit.lockedText", { n: u.from, have: reach })),
    ...(open ? [el("p", "stat-line", el("span", "", t(u.stat)), el("b", "", `×${decimal(u.value)}`))] : []),
  );
}
