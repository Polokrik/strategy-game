import { sfx } from "./audio";
import { t } from "./i18n";
import { icon } from "./icons";
import { buzz } from "./settings";
import { $, el, label } from "./ui";

/**
 * La fenêtre Armée. Chaque mode l'ouvre avec ses propres lignes et sa propre monnaie : on améliore toujours l'armée là
 * où elle se bat (retour de jeu : un onglet séparé, à lire sans rien pouvoir y faire, n'avait pas de sens).
 */
export interface ArmyRow {
  picture: HTMLElement;
  name: string;
  /** ce que l'unité apporte aujourd'hui, et ce que donnerait le niveau suivant */
  effect: string;
  level: number;
  max: number;
  /** null : au maximum */
  cost: number | null;
  can: boolean;
  /** condition d'ouverture, si l'unité n'est pas encore là */
  locked?: string;
  buy(): boolean;
}
export interface ArmySpec {
  title: string;
  purse(): number;
  rows(): readonly ArmyRow[];
  note: string;
  closed(): void;
}

let open: ArmySpec | null = null;

function render(): void {
  if (!open) return;
  $("army-title").textContent = open.title;
  $("army-purse").textContent = String(open.purse());
  $("army-note").textContent = open.note;
  $("army-list").replaceChildren(
    ...open.rows().map((r) => {
      const text = el("div", "mtext", r.name, el("small", "", r.locked ?? r.effect));
      const pic = el("span", "pic", r.picture);
      if (r.locked) return el("li", "locked", pic, text, icon("lock", 3));
      text.append(pips(r.level, r.max));
      const b = el("button", "btn btn-gold");
      if (r.cost === null) label(b, t("common.max"));
      else b.append(icon("coin", 2), String(r.cost));
      b.disabled = !r.can;
      b.setAttribute("aria-label", `${r.name} : ${r.cost ?? t("common.max")}`);
      b.addEventListener("click", () => {
        if (!r.buy()) return;
        sfx("build");
        buzz(15);
        render();
      });
      return el("li", "", pic, text, b);
    }),
  );
}

export function openArmy(spec: ArmySpec): void {
  open = spec;
  sfx("click");
  render();
  $("army").hidden = false;
}

export function initArmy(): void {
  $("army-ok").addEventListener("click", () => {
    $("army").hidden = true;
    open?.closed();
    open = null;
  });
}

/** Pastilles de niveau : pleines jusqu'à `n`, vides ensuite. */
export function pips(n: number, max: number): HTMLElement {
  const box = el("span", "pips");
  for (let i = 0; i < max; i++) box.append(el("i", i < n ? "on" : ""));
  return box;
}
