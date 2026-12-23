import { type ArmyRow, openArmy } from "../army";
import { sfx } from "../audio";
import type { BattleRequest, BattleResult } from "../battle";
import { decimal, pick, t } from "../i18n";
import { icon, imageOf } from "../icons";
import type { View } from "../render";
import { buzz } from "../settings";
import { store } from "../store";
import { type Sprite, cannon, minion, rider, shield } from "../sprites";
import { FACTION, OWNER } from "../theme";
import { $, type ResultSpec, ask, btn, chip, el, fmtTime, label, segmented } from "../ui";
import {
  type CampaignState,
  type Estimate,
  INCOME,
  MERC_TROOPS,
  type Mission,
  AUTO_SLOT_COST,
  UNITS,
  UNIT_MAX,
  type UnitId,
  canTrain,
  drillTroops,
  train,
  unitCost,
  unitEffect,
  unitLevel,
  unitOpen,
  type Stake,
  type Threat,
  type TurnEvent,
  type TurnReport,
  attackerTroops,
  autoSlotCost,
  battleLevel,
  buyAutoSlot,
  canHire,
  canAttack,
  canBuyAutoSlot,
  canFortify,
  dangerOf,
  defenseLevel,
  defenseOf,
  deserialize,
  eraOf,
  estimate,
  fortCost,
  fortOf,
  fortify,
  goalOf,
  hire,
  mercCost,
  mercTroops,
  missionText,
  newCampaign,
  passTurn,
  playAttack,
  playDefense,
  provincesOf,
  scenarioOf,
  serialize,
  setPace,
  targets,
  threatOn,
  threatsOnCrown,
  yearOf,
} from "./campaign";
import { CROWN, FACTIONS, type FactionId, HISTORY, MAP, PROVINCES, type ProvinceId, SCENARIOS, START_OWNERS, tierOf } from "./france";
import { STYLE_NAMES, factionText, historyNote, provinceName } from "./names";
import { CAMPAIGN_MARGIN, drawCampaign, provinceAt } from "./render";

/** L'écran de la campagne de France : menu, carte, fiche de province, animation de fin de tour, chronique, missions. */

const KEY = "conquete.campagne"; // ancienne sauvegarde unique, reprise dans son scénario
const KEY_JOURNAL = "conquete.journal";
const KEY_DIFFICULTY = "conquete.difficulte";
const keyOf = (scenario: string): string => `${KEY}.${scenario}`;
export const DIFFICULTIES = [0.8, 1, 1.25, 1.5, 1.8] as const;
/** Durée d'une attaque dans l'animation de fin de tour ; un peu moins quand il y en a beaucoup. */
const PHASE_SECONDS = 1.35;

export type CampaignMode = "campaign" | "pick" | "chronicle";
export interface CampaignHost {
  mode(m: CampaignMode | "menu"): void;
  layout(): void;
  refreshMenu(): void;
  battle(r: BattleRequest): void;
  result(r: ResultSpec): void;
}

export function createCampaignScreen(host: CampaignHost) {
  /** une sauvegarde par scénario : chaque campagne garde sa propre partie */
  const saves: Record<string, CampaignState | null> = {};
  let camp: CampaignState | null = null;
  let preview: CampaignState | null = null;
  let selected: ProvinceId | null = null;
  /** l'animation de fin de tour : les attaques défilent une à une sur la carte */
  let phase: { report: TurnReport; i: number; start: number; view: Record<ProvinceId, FactionId>; told: boolean } | null = null;
  /** « Fais ton histoire » : la province de départ envisagée */
  let picking: { scenario: string; start: ProvinceId | null } | null = null;
  let scenarioPick = 0;
  let difficulty = Number(store(KEY_DIFFICULTY) ?? 1.25);
  if (!(DIFFICULTIES as readonly number[]).includes(difficulty)) difficulty = 1.25;

  for (const sc of SCENARIOS) saves[sc.id] = deserialize(store(keyOf(sc.id)));
  const legacy = deserialize(store(KEY));
  if (legacy && !saves[legacy.scenario]) saves[legacy.scenario] = legacy;
  readPace();

  const save = (): void => {
    if (!camp) return;
    saves[camp.scenario] = camp;
    store(keyOf(camp.scenario), serialize(camp));
  };
  const note = (id: ProvinceId): string => {
    const h = HISTORY[id];
    return h ? historyNote(id, h.note) : "";
  };
  const joined = (id: ProvinceId): string => (HISTORY[id] ? t("camp.joined", { note: note(id), year: HISTORY[id].joined }) : "");

  /* ---------- menu ---------- */

  const savedNow = (): CampaignState | null => {
    const s = saves[SCENARIOS[scenarioPick].id];
    return s?.status === "playing" ? s : null;
  };

  function renderMenu(): void {
    const sc = SCENARIOS[scenarioPick];
    segmented($("scenarios"), SCENARIOS.map((s) => pick(s.short)), scenarioPick, (i) => {
      scenarioPick = i;
      sfx("click");
      host.refreshMenu();
    });
    $("c-title").textContent = pick(sc.title);
    $("c-blurb").textContent = pick(sc.blurb);
    const saved = savedNow();
    // avec une partie en cours, le réglage la concerne directement ; sinon c'est celui de la prochaine
    const level = saved ? (saved.difficulty ?? 1) : difficulty;
    segmented($("difficulty"), DIFFICULTIES.map((_, i) => t(`camp.diff.${i as 0 | 1 | 2 | 3 | 4}`)), (DIFFICULTIES as readonly number[]).indexOf(level), (i) => {
      if (saved) {
        saved.difficulty = DIFFICULTIES[i];
        store(keyOf(saved.scenario), serialize(saved));
      } else {
        difficulty = DIFFICULTIES[i];
        store(KEY_DIFFICULTY, String(difficulty));
      }
      sfx("click");
      renderMenu();
    });
    $("diff-note").textContent = t(saved ? "camp.diffSaved" : "camp.diffNext");
    const cont = btn("c-continue");
    cont.hidden = !saved;
    cont.textContent = saved ? t("camp.continue", { n: saved.turn + 1 }) : "";
    btn("c-new").className = `btn ${saved ? "btn-blue" : "btn-green"}`;
    $("c-eyebrow").textContent = t(saved ? "camp.saved" : "camp.noSave");
    preview = saved ?? newCampaign(sc.custom ? "la-france-se-fait" : sc.id, 1);
  }

  async function startNew(): Promise<void> {
    if (savedNow() && !(await ask(t("camp.replace"), t("camp.replaceOk")))) return;
    const sc = SCENARIOS[scenarioPick];
    if (sc.custom) {
      picking = { scenario: sc.id, start: null };
      preview = newCampaign("la-france-se-fait", 1);
      host.mode("pick");
      renderPick();
      host.layout();
      return;
    }
    open(newCampaign(sc.id, undefined, difficulty));
  }

  function open(c: CampaignState): void {
    camp = c;
    save();
    show();
  }

  function show(): void {
    if (!camp) return host.mode("menu");
    selected = null;
    phase = null;
    host.mode("campaign");
    $("camp-panel").hidden = false;
    $("camp-banner").hidden = true;
    render();
    host.layout();
  }

  /* ---------- carte et fiche ---------- */

  const dots = (n: number): string => "●".repeat(n) + "○".repeat(5 - n);

  function renderHud(c: CampaignState): void {
    $("camp-when").textContent = t("camp.when", { year: yearOf(c), n: c.turn + 1 });
    $("gold-n").textContent = String(c.gold);
    $("mission-n").textContent = String(c.missions.length);
    btn("camp-missions").setAttribute("aria-label", t("camp.missionsOf", { n: c.missions.length }));
    const goal = goalOf(c);
    const held = goal.filter((id) => c.owner[id] === CROWN).length;
    $("camp-goal").textContent =
      scenarioOf(c).goal === "all"
        ? t("camp.provinces", { n: provincesOf(c, CROWN).length, total: MAP.provinces.length })
        : t("camp.goal", { n: held, total: goal.length });
    const n = threatsOnCrown(c).length;
    $("camp-threats").hidden = n === 0;
    $("camp-threats").textContent = t("camp.threats", { n });
  }

  /** Estimations en cours pour la fiche affichée ; elles avancent dans `frame`, sans bloquer l'écran. */
  let jobs: { e: Estimate; show: (p: number) => void }[] = [];
  function forecast(c: CampaignState, id: ProvinceId, kind: Stake, show: (p: number) => void): void {
    const e = estimate(c, id, kind);
    if (e.value !== null) show(e.value);
    else jobs.push({ e, show });
  }

  const chips = (): HTMLElement => $("cp-chips");
  function face(faction: FactionId, head: string, title: string): void {
    $("cp-dot").style.background = (FACTION[faction] ?? FACTION.neutral).fill;
    $("cp-faction").textContent = head;
    $("cp-name").textContent = title;
  }

  /** Fiche de la province choisie : qui la tient, à quel point c'est dur, ce qu'on peut faire. */
  function render(): void {
    const c = camp!;
    renderHud(c);
    jobs = [];
    const main = btn("cp-main");
    const fort = btn("cp-fort");
    const army = btn("cp-army");
    chips().replaceChildren();
    fort.hidden = true;
    main.hidden = true;
    main.disabled = false;
    $("cp-pass").hidden = false;
    army.hidden = selected !== null || c.status !== "playing";
    army.classList.toggle("news", UNITS.some((u) => canTrain(c, u.id)));
    const mercs = btn("cp-merc");
    const price = mercCost(c);
    mercs.hidden = true;
    mercs.disabled = !canHire(c);
    label(mercs, t("camp.mercs", { n: MERC_TROOPS }), price === null ? t("common.max") : t("camp.cost", { n: price }));
    const id = selected;
    if (!id) {
      face(CROWN, `${factionText(CROWN).name} · ${t(eraOf(c).name)}`, t("camp.pick"));
      $("cp-note").textContent = t(threatsOnCrown(c).length > 0 ? "camp.helpThreat" : "camp.help");
      return;
    }

    const owner = c.owner[id];
    const level = fortOf(c, id);
    const count = provincesOf(c, owner).length;
    const vars = { faction: factionText(owner).name, n: count, style: pick(STYLE_NAMES[FACTIONS[owner].style]) };
    face(owner, t(owner === CROWN ? "camp.held" : "camp.heldStyle", vars), provinceName(id));
    const threat = threatOn(c, id);
    const defense = level ? t("camp.defenseFort", { n: defenseOf(c, id), fort: level }) : t("camp.defense", { n: defenseOf(c, id) });

    if (owner === CROWN) {
      chips().append(chip(t("camp.income", { n: INCOME[tierOf(id)] })), chip(t("camp.fortLevel", { n: level })));
      fort.hidden = false;
      const cost = fortCost(c, id);
      label(fort, t("camp.fort"), cost === null ? t("common.max") : t("camp.cost", { n: cost }));
      fort.disabled = !canFortify(c, id);
      if (!threat) {
        $("cp-note").textContent = t("camp.calm", { note: note(id) });
        return;
      }
      const play = chip(t("camp.oddsWait"), "wait");
      const alone = chip(t("camp.oddsWait"), "wait");
      chips().append(chip(t("camp.threatFrom", { faction: factionText(threat.attacker).mid, from: provinceName(threat.from) }), "alert"), play, alone);
      forecast(c, id, "defend", (p) => {
        play.className = `chip${p < 0.5 ? " alert" : p >= 0.75 ? " good" : ""}`;
        play.textContent = t("camp.odds", { n: Math.round(p * 100) });
      });
      forecast(c, id, "auto", (p) => {
        alone.className = `chip${p < 0.5 ? " alert" : ""}`;
        alone.textContent = t("camp.oddsAuto", { n: Math.round(p * 100) });
      });
      main.hidden = false;
      mercs.hidden = false;
      main.disabled = c.status !== "playing";
      main.textContent = t("camp.defend");
      $("cp-note").textContent = t("camp.defendNote", { def: defenseOf(c, id) + drillTroops(c) + mercTroops(c), atk: attackerTroops(c, threat.attacker) });
      return;
    }

    if (canAttack(c, id)) {
      const danger = chip(t("camp.oddsWait"), "wait");
      chips().append(danger, chip(t("camp.army", { n: attackerTroops(c, CROWN) + drillTroops(c) + mercTroops(c) }), c.mercs ? "good" : ""), chip(defense));
      forecast(c, id, "attack", (p) => {
        const d = dangerOf(p);
        danger.className = `chip danger-${d}`;
        danger.textContent = `${dots(d)} ${t(`camp.danger.${d}`)}`;
      });
      main.hidden = false;
      mercs.hidden = false;
      main.textContent = t("camp.attack");
    } else chips().append(chip(defense), chip(t("camp.far")));
    if (threat) chips().append(chip(t("camp.targeted", { faction: factionText(threat.attacker).mid }), "alert"));
    $("cp-note").textContent = joined(id);
  }

  function renderPick(): void {
    const id = picking?.start ?? null;
    const main = btn("cp-main");
    jobs = [];
    $("cp-fort").hidden = true;
    $("cp-army").hidden = true;
    $("cp-merc").hidden = true;
    $("cp-pass").hidden = true;
    main.hidden = false;
    main.textContent = t("camp.startHere");
    main.disabled = id === null;
    chips().replaceChildren();
    if (!id) {
      face(CROWN, pick(SCENARIOS[scenarioPick].title), t("camp.pickStartName"));
      $("cp-note").textContent = t("camp.pickStartNote");
      return;
    }
    const owner = START_OWNERS[id];
    face(owner, t("camp.in1180", { faction: factionText(owner).name }), provinceName(id));
    chips().append(
      chip(t(`camp.size.${tierOf(id)}`)),
      chip(t("camp.neighbors", { n: PROVINCES[id].neighbors.length })),
      chip(t("camp.income", { n: INCOME[tierOf(id)] })),
    );
    $("cp-note").textContent = joined(id);
  }

  function select(id: ProvinceId | null): void {
    if (id !== selected && id) sfx("click");
    selected = id;
    render();
    host.layout();
  }

  /* ---------- armée : les unités s'entraînent ici, avec l'or de la campagne ---------- */

  const PICTURES: Record<UnitId, () => Sprite> = {
    infantry: () => minion(OWNER[1], 0),
    cavalry: () => rider(OWNER[1], 0),
    crossbow: () => shield(OWNER[1]),
    artillery: () => cannon(OWNER[1]),
  };

  function showArmy(): void {
    const c = camp;
    if (!c || phase) return;
    const show = (id: UnitId, n: number): string => (id === "infantry" ? `+${unitEffect(id, n)}` : `×${decimal(unitEffect(id, n))}`);
    openArmy({
      title: t("army.title"),
      note: t("army.note"),
      purse: () => c.gold,
      rows: (): ArmyRow[] => [
        ...UNITS.map((u): ArmyRow => {
          const level = unitLevel(c, u.id);
          const cost = unitCost(c, u.id);
          return {
            picture: imageOf(PICTURES[u.id](), 3, `unit-${u.id}`),
            name: t(`unit.${u.id}`),
            effect: `${cost === null ? show(u.id, level) : `${show(u.id, level)} → ${show(u.id, level + 1)}`} ${t(`unit.${u.id}.desc`)}`,
            level,
            max: UNIT_MAX,
            cost,
            can: canTrain(c, u.id),
            locked: unitOpen(c, u.id) ? undefined : t("unit.locked", { n: u.from, have: c.reach }),
            buy: () => train(c, u.id) !== null,
          };
        }),
        {
          picture: icon("fast", 3),
          name: t("game.auto"),
          effect: t("unit.slots", { n: c.autoSlots }),
          level: c.autoSlots,
          max: AUTO_SLOT_COST.length,
          cost: autoSlotCost(c),
          can: canBuyAutoSlot(c),
          buy: () => buyAutoSlot(c) !== null,
        },
      ],
      closed() {
        save();
        render();
        host.layout();
      },
    });
  }

  /* ---------- actions ---------- */

  function mainAction(): void {
    if (picking) {
      if (!picking.start) return;
      const { scenario, start } = picking;
      picking = null;
      sfx("build");
      return open(newCampaign(scenario, undefined, difficulty, start));
    }
    const c = camp;
    const id = selected;
    if (!c || !id || c.status !== "playing") return;
    const threat = threatOn(c, id);
    if (c.owner[id] === CROWN && threat)
      host.battle({ def: { ...defenseLevel(c, threat), notion: "" }, pauseText: t("pause.defend"), retreat: true, done: (r) => afterBattle("defend", id, r, threat) });
    else if (canAttack(c, id)) host.battle({ def: { ...battleLevel(c, id), notion: "" }, pauseText: t("pause.attack"), retreat: true, done: (r) => afterBattle("attack", id, r) });
  }

  function afterBattle(kind: "attack" | "defend", target: ProvinceId, r: BattleResult, threat?: Threat): void {
    const c = camp!;
    logBattle(c, kind, target, r);
    const before = { ...c.owner };
    const report = kind === "attack" ? playAttack(c, target, r.won, r.seconds) : playDefense(c, threat!, r.won, r.seconds);
    save();
    const go = (): void => {
      show();
      startPhase(report, before);
    };
    if (r.retreated) return go();
    host.result({
      won: r.won,
      title: t(kind === "attack" ? (r.won ? "end.provinceWon" : "end.repelled") : r.won ? "end.provinceHeld" : "end.provinceLost"),
      stats: [
        { label: t("end.time"), value: fmtTime(r.seconds) },
        { label: t("end.captures"), value: String(r.captures) },
        { label: t("end.land"), value: `${r.land}/${r.total}` },
      ],
      actions: [{ text: t("common.continue"), kind: "green", run: go }],
    });
  }

  function pass(): void {
    if (!camp || camp.status !== "playing") return;
    const before = { ...camp.owner };
    const report = passTurn(camp);
    save();
    sfx("turn");
    show();
    startPhase(report, before);
  }

  /* ---------- missions et chronique ---------- */

  function missionProgress(c: CampaignState, m: Mission): string {
    const left = Math.max(0, m.expires - c.turn);
    const when = left <= 1 ? t("camp.lastTurn") : t("camp.turnsLeft", { n: left });
    return m.n && m.n > 1 ? `${Math.min(m.progress, m.n)}/${m.n} · ${when}` : when;
  }

  function showMissions(): void {
    const c = camp;
    if (!c) return;
    sfx("click");
    $("mission-list").replaceChildren(
      ...c.missions.map((m) =>
        el("li", "", el("div", "mtext", missionText(m), el("small", "", missionProgress(c, m))), el("div", "reward", icon("coin", 2), String(m.reward))),
      ),
    );
    $("missions").hidden = false;
  }

  function describe(e: TurnEvent, verdict: boolean): string {
    const who = factionText(e.attacker);
    const line = t("evt.attack", { faction: who.name, pl: who.pl, name: provinceName(e.target) });
    if (!verdict) return `${line}…`;
    return t(e.won ? (e.defender === CROWN ? "evt.falls" : "evt.taken") : "evt.repelled", { line });
  }

  function startPhase(report: TurnReport, before: Record<ProvinceId, FactionId>): void {
    phase = { report, i: 0, start: 0, view: { ...before }, told: false };
    if (report.events.length === 0) return endPhase();
    $("camp-panel").hidden = true;
    $("camp-banner").hidden = false;
    host.layout();
  }

  function endPhase(): void {
    const report = phase?.report;
    phase = null;
    $("camp-banner").hidden = true;
    $("camp-panel").hidden = false;
    render();
    host.layout();
    if (!report) return;
    $("chr-title").textContent = t("camp.chronicle", { year: yearOf(camp!) });
    $("chr-lines").replaceChildren(...(report.lines.length ? report.lines : [t("camp.quiet")]).map((l) => el("li", "", l)));
    if (report.reward + report.income > 0) sfx("coin");
    host.mode("chronicle");
  }

  /** Fait avancer l'animation de fin de tour et retourne l'attaque affichée. `now` en secondes. */
  function stepPhase(now: number): { event: TurnEvent; t: number } | null {
    if (!phase) return null;
    if (phase.start === 0) phase.start = now;
    const { events } = phase.report;
    const span = events.length > 4 ? PHASE_SECONDS * 0.7 : PHASE_SECONDS;
    const k = (now - phase.start) / span;
    const event = events[phase.i];
    if (k > 0.55 && !phase.told) {
      phase.told = true;
      if (event.won) phase.view[event.target] = event.attacker;
      const good = event.attacker === CROWN ? event.won : event.defender === CROWN ? !event.won : null;
      sfx(good === null ? "hit" : good ? "capture" : "lost", 1);
      if (good === false) buzz([30, 40, 30]);
    }
    const text = describe(event, k > 0.55);
    if ($("camp-banner").textContent !== text) $("camp-banner").textContent = text;
    if (k >= 1) {
      phase.i++;
      phase.start = now;
      phase.told = false;
      if (phase.i >= events.length) {
        endPhase();
        return null;
      }
      return { event: events[phase.i], t: 0 };
    }
    return { event, t: k };
  }

  function afterChronicle(): void {
    const c = camp;
    if (!c || c.status === "playing") return show();
    const won = c.status === "won";
    sfx(won ? "win" : "lose");
    host.result({
      won,
      title: t(won ? "end.goal" : "end.fallen"),
      stats: [
        { label: t("end.time"), value: t("end.years", { n: yearOf(c) - scenarioOf(c).startYear }) },
        { label: t("end.land"), value: `${provincesOf(c, CROWN).length}/${MAP.provinces.length}` },
      ],
      actions: [{ text: t("common.menu"), kind: "green", run: () => host.mode("menu") }],
    });
  }

  /* ---------- journal de jeu : le rythme du joueur sert à estimer ses chances ---------- */

  function logBattle(c: CampaignState, kind: "attack" | "defend", target: ProvinceId, r: BattleResult): void {
    const gaps = r.orders.slice(1).map((x, i) => x - r.orders[i]);
    const entry = {
      scenario: c.scenario,
      difficulty: c.difficulty ?? 1,
      turn: c.turn + 1,
      kind,
      target,
      won: r.won,
      seconds: Math.round(r.seconds),
      orders: r.orders.length,
      gap: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
      auto: r.auto,
      plans: r.plans,
      cases: c.autoSlots,
      gold: c.gold,
    };
    try {
      const all = JSON.parse(store(KEY_JOURNAL) ?? "[]") as unknown[];
      store(KEY_JOURNAL, JSON.stringify([...all, entry].slice(-200)));
    } catch {
      /* journal facultatif */
    }
    readPace();
  }
  function readPace(): void {
    try {
      // une bataille préparée à la pause ne dit rien du rythme : peu d'ordres, mais bien pensés
      const gaps = (JSON.parse(store(KEY_JOURNAL) ?? "[]") as { gap: number | null; plans?: number }[]).slice(-12).flatMap((e) => (e.gap && !e.plans ? [e.gap] : []));
      if (gaps.length >= 3) setPace(gaps.sort((a, b) => a - b)[gaps.length >> 1]);
    } catch {
      /* journal illisible : on garde un rythme moyen */
    }
  }

  /* ---------- affichage et gestes ---------- */

  function draw(ctx: CanvasRenderingContext2D, view: View, now: number, mode: "menu" | CampaignMode): void {
    // quelques millisecondes d'estimation par image, pas plus
    const until = performance.now() + 7;
    while (jobs.length && performance.now() < until) {
      if (!jobs[0].e.step()) continue;
      const { e, show } = jobs.shift()!;
      show(e.value!);
    }
    const c = mode === "menu" || mode === "pick" ? preview : camp;
    if (!c) return;
    const anim = mode === "campaign" ? stepPhase(now) : null;
    const live = mode === "campaign" && !phase;
    drawCampaign(ctx, view, c, {
      ownerView: phase?.view,
      selected: mode === "pick" ? (picking?.start ?? null) : live ? selected : null,
      attackable: live ? targets(c) : [],
      goal: mode === "pick" ? [] : goalOf(c),
      threats: live ? c.threats : [],
      anim,
      time: now,
    });
  }

  /** Toucher en (x, y), coordonnées de la carte avec sa marge. */
  function tap(x: number, y: number, mode: "pick" | "campaign"): void {
    if (phase) return endPhase();
    const id = provinceAt(x - CAMPAIGN_MARGIN, y - CAMPAIGN_MARGIN);
    if (mode === "campaign") return select(id);
    if (!picking) return;
    if (id) sfx("click");
    picking.start = id;
    renderPick();
    host.layout();
  }

  $("c-continue").addEventListener("click", () => {
    const s = savedNow();
    if (!s) return;
    camp = s;
    show();
  });
  $("c-new").addEventListener("click", () => void startNew());
  $("camp-back").addEventListener("click", () => host.mode("menu"));
  $("pick-back").addEventListener("click", () => {
    picking = null;
    host.mode("menu");
  });
  $("cp-main").addEventListener("click", mainAction);
  $("cp-fort").addEventListener("click", () => {
    if (!camp || !selected || !fortify(camp, selected)) return;
    sfx("build");
    save();
    render();
  });
  $("cp-merc").addEventListener("click", () => {
    if (!camp || !hire(camp)) return;
    sfx("coin");
    save();
    render();
  });
  $("cp-army").addEventListener("click", showArmy);
  $("camp-gold").addEventListener("click", showArmy);
  $("cp-pass").addEventListener("click", pass);
  $("camp-missions").addEventListener("click", showMissions);
  $("missions-ok").addEventListener("click", () => ($("missions").hidden = true));
  $("camp-threats").addEventListener("click", () => camp && select(threatsOnCrown(camp)[0]?.target ?? null));
  $("chr-ok").addEventListener("click", afterChronicle);

  return {
    renderMenu,
    draw,
    tap,
    /** redessine les textes après un changement de langue */
    relabel(): void {
      if (picking) renderPick();
      else if (camp && !phase) render();
    },
    inPhase: () => phase !== null,
    journal: () => store(KEY_JOURNAL) ?? "[]",
  };
}
