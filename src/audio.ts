import { settings } from "./settings";

/**
 * Tout le son est synthétisé : bruitages et deux airs, écrits note à note, sans aucun fichier. Rien ne démarre avant
 * le premier toucher (les navigateurs l'imposent), et tout se tait quand la page passe à l'arrière-plan.
 */
let ctx: AudioContext | null = null;
let sfxBus: GainNode;
let musicBus: GainNode;
let noise: AudioBuffer;

const SFX_VOLUME = 0.5;
const MUSIC_VOLUME = 0.17;

export function unlockAudio(): void {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    connect(ctx, ctx.destination);
  }
  if (ctx.state === "suspended" && !document.hidden) void ctx.resume();
}

function connect(c: BaseAudioContext, out: AudioNode): void {
  const squash = c.createDynamicsCompressor();
  squash.threshold.value = -14;
  squash.ratio.value = 6;
  squash.connect(out);
  sfxBus = c.createGain();
  sfxBus.gain.value = settings.sound ? SFX_VOLUME : 0;
  sfxBus.connect(squash);
  musicBus = c.createGain();
  musicBus.gain.value = settings.music ? MUSIC_VOLUME : 0;
  musicBus.connect(squash);
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

/** À appeler quand un réglage change. */
export function refreshAudio(): void {
  if (!ctx) return;
  sfxBus.gain.setTargetAtTime(settings.sound ? SFX_VOLUME : 0, ctx.currentTime, 0.03);
  musicBus.gain.setTargetAtTime(settings.music ? MUSIC_VOLUME : 0, ctx.currentTime, 0.12);
}

document.addEventListener("visibilitychange", () => {
  if (!ctx) return;
  void (document.hidden ? ctx.suspend() : ctx.resume());
});

/* ---------- briques ---------- */

interface Tone {
  type?: OscillatorType;
  vol?: number;
  /** fréquence d'arrivée, pour un glissement */
  to?: number;
  at?: number;
}
function tone(freq: number, dur: number, { type = "square", vol = 0.3, to, at = 0 }: Tone = {}, bus = sfxBus, c: BaseAudioContext = ctx!): void {
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function hiss(dur: number, { freq = 1200, q = 0.8, vol = 0.3, at = 0, type = "bandpass" as BiquadFilterType } = {}, bus = sfxBus, c: BaseAudioContext = ctx!): void {
  const t = c.currentTime + at;
  const s = c.createBufferSource();
  s.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(bus);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}
const semi = (base: number, n: number): number => base * 2 ** (n / 12);

/* ---------- bruitages ---------- */

const SOUNDS = {
  click: () => tone(520, 0.05, { type: "triangle", vol: 0.35, to: 700 }),
  /** un territoire de plus dans le geste : la note monte avec leur nombre */
  gather: (n: number) => tone(semi(392, Math.min(12, n * 2)), 0.08, { type: "triangle", vol: 0.4 }),
  send: () => {
    hiss(0.12, { freq: 900, vol: 0.16 });
    tone(300, 0.07, { vol: 0.1, to: 420 });
    tone(450, 0.08, { vol: 0.1, to: 600, at: 0.05 });
  },
  hit: () => {
    hiss(0.12, { freq: 420, vol: 0.4, type: "lowpass" });
    tone(150, 0.1, { type: "triangle", vol: 0.45, to: 60 });
  },
  clash: () => {
    hiss(0.14, { freq: 3800, q: 2, vol: 0.3 });
    tone(1180, 0.1, { vol: 0.07, to: 900 });
    tone(1570, 0.12, { vol: 0.06, to: 1250, at: 0.02 });
    tone(130, 0.12, { type: "triangle", vol: 0.4, to: 55 });
  },
  capture: (combo: number) => {
    const root = semi(523.25, Math.min(9, combo - 1));
    [0, 4, 7].forEach((n, i) => tone(semi(root, n), 0.11, { vol: 0.16, at: i * 0.055 }));
    tone(semi(root, 12), 0.22, { vol: 0.16, at: 0.165 });
    hiss(0.1, { freq: 600, vol: 0.22, type: "lowpass" });
  },
  lost: () => [0, -3, -7].forEach((n, i) => tone(semi(349, n), 0.16, { type: "sawtooth", vol: 0.13, at: i * 0.09 })),
  warn: () => [0, 0.14].forEach((at) => tone(740, 0.08, { vol: 0.14, at })),
  build: () => {
    [0, 0.12, 0.24].forEach((at) => {
      hiss(0.05, { freq: 2200, vol: 0.22, at });
      tone(210, 0.06, { type: "triangle", vol: 0.4, to: 130, at });
    });
    [7, 12].forEach((n, i) => tone(semi(523, n), 0.14, { vol: 0.12, at: 0.36 + i * 0.07 }));
  },
  coin: (i = 0) => {
    tone(988, 0.06, { vol: 0.12, at: i * 0.07 });
    tone(1319, 0.16, { vol: 0.12, at: i * 0.07 + 0.05 });
  },
  star: (i: number) => [0, 7, 12].forEach((n, k) => tone(semi(659, n + i * 2), 0.16, { type: "triangle", vol: 0.3, at: k * 0.05 })),
  win: () => {
    const line: [number, number][] = [[0, 0], [0, 0.13], [0, 0.26], [4, 0.39], [2, 0.55], [4, 0.68], [7, 0.81]];
    for (const [n, at] of line) {
      tone(semi(523.25, n), 0.17, { vol: 0.17, at });
      tone(semi(392, n), 0.17, { vol: 0.1, at });
    }
    for (const n of [0, 4, 7, 12]) tone(semi(523.25, n), 0.7, { type: "triangle", vol: 0.14, at: 0.98 });
  },
  lose: () => [[0, 0], [-2, 0.22], [-4, 0.44], [-7, 0.7]].forEach(([n, at]) => tone(semi(330, n), 0.34, { type: "triangle", vol: 0.32, at })),
  turn: () => {
    hiss(0.25, { freq: 700, vol: 0.12 });
    tone(262, 0.18, { type: "triangle", vol: 0.25, to: 392 });
  },
};
type Sounds = typeof SOUNDS;
const lastPlayed = new Map<string, number>();
/** Joue un bruitage ; le même ne se répète pas à moins de 45 ms (vingt assauts simultanés restent audibles). */
export function sfx<K extends keyof Sounds>(name: K, ...args: Parameters<Sounds[K]>): void {
  if (!ctx || !settings.sound || ctx.state !== "running") return;
  if (ctx.currentTime - (lastPlayed.get(name) ?? -1) < 0.045) return;
  lastPlayed.set(name, ctx.currentTime);
  (SOUNDS[name] as (...a: unknown[]) => void)(...args);
}

/* ---------- musique ---------- */

/** Un air : accords par mesure, mélodie en croches (« . » prolonge ou se tait), tempo, percussions. */
export interface Tune {
  bpm: number;
  drums: boolean;
  /** [fondamentale de basse, notes de l'arpège] */
  chords: readonly string[];
  melody: readonly string[];
}
const CHORDS: Record<string, readonly string[]> = {
  Dm: ["D2", "D4", "F4", "A4"],
  C: ["C2", "C4", "E4", "G4"],
  Bb: ["A#1", "D4", "F4", "A#4"],
  F: ["F2", "C4", "F4", "A4"],
  Gm: ["G2", "D4", "G4", "A#4"],
  A: ["A1", "C#4", "E4", "A4"],
};
export const TUNES: Record<"menu" | "battle", Tune> = {
  menu: {
    bpm: 92,
    drums: false,
    chords: ["Dm", "C", "Bb", "C", "Dm", "F", "C", "Dm", "F", "C", "Gm", "Dm", "Bb", "F", "C", "Dm"],
    melody: [
      "D5 . F5 E5 D5 . A4 .", "C5 . E5 D5 C5 . G4 .", "A#4 . D5 C5 A#4 . F4 .", "G4 A4 A#4 C5 D5 . E5 .",
      "F5 . A5 G5 F5 . D5 .", "C5 . F5 E5 F5 . A5 .", "G5 . E5 . C5 D5 E5 .", "D5 . . . - . . .",
      "A5 . G5 F5 . F5 G5 A5", "G5 . E5 . C5 . . .", "A#4 C5 D5 . G5 . F5 .", "F5 . E5 . D5 . . .",
      "D5 . F5 . A#5 . A5 .", "A5 . G5 . F5 . C5 .", "E5 . D5 . C5 . E5 .", "D5 . . . - . . .",
    ],
  },
  battle: {
    bpm: 132,
    drums: true,
    chords: ["Dm", "Dm", "Bb", "C", "Dm", "F", "C", "A", "Dm", "C", "Bb", "F", "Gm", "Dm", "A", "Dm"],
    melody: [
      "D5 D5 - D5 F5 . E5 .", "D5 . C5 . A4 . C5 .", "A#4 A#4 - D5 F5 . D5 .", "C5 . E5 . G5 . E5 .",
      "F5 F5 - F5 A5 . G5 .", "F5 . E5 . C5 . F5 .", "E5 . D5 . C5 . E5 .", "A4 . C#5 . E5 . G5 .",
      "A5 . . F5 G5 A5 . .", "G5 . . E5 F5 G5 . .", "F5 . . D5 E5 F5 . .", "C5 F5 - C5 A4 . C5 .",
      "D5 . G5 . A#5 . A5 .", "A5 . F5 . D5 . F5 .", "E5 . C#5 . A4 . E5 .", "D5 . - . D5 . - .",
    ],
  },
};
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** « A#4 » → fréquence (la 440). */
export function pitch(note: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(note);
  if (!m) throw new Error(`note inconnue : ${note}`);
  return 440 * 2 ** ((NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12 - 69) / 12);
}

/** Joue la croche `i` d'un air, `at` secondes après maintenant. */
function playStep(tune: Tune, i: number, at: number, c: BaseAudioContext, bus: AudioNode): void {
  const eighth = 30 / tune.bpm;
  const bar = Math.floor(i / 8) % tune.chords.length;
  const k = i % 8;
  const [bass, ...arp] = CHORDS[tune.chords[bar]];
  const line = tune.melody[bar].split(" ");
  const out = bus as GainNode;
  const note = line[k];
  if (note !== "." && note !== "-") {
    let len = 1;
    while (k + len < 8 && line[k + len] === ".") len++;
    tone(pitch(note), eighth * Math.min(len, 4) * 0.95, { vol: 0.34, at }, out, c);
  }
  // basse : posée au menu, en croches à la bataille
  if (tune.drums || k === 0 || k === 4) tone(pitch(bass) * (tune.drums && k % 2 ? 2 : 1), eighth * (tune.drums ? 0.8 : 3.4), { type: "triangle", vol: 0.85, at }, out, c);
  tone(pitch(arp[[0, 1, 2, 1][k % 4]]), eighth * 0.7, { type: "triangle", vol: 0.24, at }, out, c);
  if (tune.drums) {
    if (k === 0 || k === 4) tone(140, 0.13, { type: "sine", vol: 1, to: 45, at }, out, c);
    if (k === 2 || k === 6) hiss(0.11, { freq: 1800, q: 0.6, vol: 0.42, at }, out, c);
    hiss(0.03, { freq: 8000, vol: 0.14, at, type: "highpass" }, out, c);
  }
}

let playing: { name: keyof typeof TUNES; step: number; next: number } | null = null;
let timer = 0;
export function music(name: keyof typeof TUNES | null): void {
  if (playing?.name === name) return;
  playing = name ? { name, step: 0, next: 0 } : null;
  if (!timer) timer = window.setInterval(schedule, 90);
}
/** Programme les croches des 300 prochaines millisecondes : le tempo ne dépend pas de la fluidité de l'affichage. */
function schedule(): void {
  if (!ctx || !playing || ctx.state !== "running" || !settings.music) {
    if (playing) playing.next = 0;
    return;
  }
  const tune = TUNES[playing.name];
  if (playing.next < ctx.currentTime) playing.next = ctx.currentTime + 0.08;
  while (playing.next < ctx.currentTime + 0.3) {
    playStep(tune, playing.step, playing.next - ctx.currentTime, ctx, musicBus);
    playing.step = (playing.step + 1) % (tune.chords.length * 8);
    playing.next += 30 / tune.bpm;
  }
}

/** Rend un air ou un bruitage hors ligne, pour vérifier niveaux et saturation sans l'écouter (outil de développement). */
export async function renderOffline(what: { tune: keyof typeof TUNES } | { sound: keyof Sounds }, seconds: number): Promise<Float32Array> {
  const off = new OfflineAudioContext(1, Math.ceil(44100 * seconds), 44100);
  const saved = { ctx, sfxBus, musicBus, noise };
  connect(off, off.destination);
  ctx = off as unknown as AudioContext;
  if ("tune" in what) {
    const tune = TUNES[what.tune];
    for (let i = 0; (i * 30) / tune.bpm < seconds; i++) playStep(tune, i, (i * 30) / tune.bpm, off, musicBus);
  } else (SOUNDS[what.sound] as (...a: unknown[]) => void)(1);
  const buf = await off.startRendering();
  ({ sfxBus, musicBus, noise } = saved);
  ctx = saved.ctx;
  return buf.getChannelData(0);
}
