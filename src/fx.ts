import { FONT_NUM, INK } from "./theme";
import { PX } from "./sprites";

/**
 * Effets d'affichage : éclats, poussière, chiffres qui s'envolent, secousse. Rien ici ne touche aux règles du jeu ;
 * tout se mesure en unités monde et en secondes d'affichage.
 */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  color: string;
  size: number;
}
interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  life: number;
  max: number;
}
interface Ring {
  x: number;
  y: number;
  color: string;
  life: number;
  max: number;
  reach: number;
}

const MAX_PARTICLES = 420;

export class Fx {
  private parts: Particle[] = [];
  private floats: Float[] = [];
  private rings: Ring[] = [];
  private shaking = 0;
  /** rebond des bâtiments : id → temps restant */
  private readonly pops = new Map<number, number>();
  /** l'utilisateur a demandé moins de mouvement : ni secousse, ni pluie d'éclats */
  calm = false;

  clear(): void {
    this.parts = [];
    this.floats = [];
    this.rings = [];
    this.pops.clear();
    this.shaking = 0;
  }

  burst(x: number, y: number, colors: readonly string[], n: number, speed: number, opt: { up?: number; g?: number; life?: number; size?: number } = {}): void {
    if (this.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n && this.parts.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      const life = (opt.life ?? 0.6) * (0.6 + Math.random() * 0.6);
      this.parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.75 - (opt.up ?? 0), g: opt.g ?? 30, life, max: life,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: (opt.size ?? 2) * PX * (Math.random() < 0.4 ? 0.5 : 1),
      });
    }
  }
  float(x: number, y: number, text: string, color: string, size = 5, life = 0.95): void {
    this.floats.push({ x, y, text, color, size, life, max: life });
  }
  ring(x: number, y: number, color: string, reach = 14): void {
    this.rings.push({ x, y, color, life: 0.45, max: 0.45, reach });
  }
  shake(power: number): void {
    if (!this.calm) this.shaking = Math.min(2.6, Math.max(this.shaking, power));
  }
  pop(id: number): void {
    this.pops.set(id, 0.28);
  }
  /** étirement d'un bâtiment : [largeur, hauteur] */
  squash(id: number): [number, number] {
    const t = this.pops.get(id);
    if (!t) return [1, 1];
    const k = Math.sin((t / 0.28) * Math.PI) * 0.16;
    return [1 - k * 0.6, 1 + k];
  }
  offset(): [number, number] {
    if (this.shaking < 0.05) return [0, 0];
    return [(Math.random() - 0.5) * this.shaking, (Math.random() - 0.5) * this.shaking];
  }

  update(dt: number): void {
    for (const p of this.parts) {
      p.life -= dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 1.6 * dt;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const f of this.floats) f.life -= dt;
    this.floats = this.floats.filter((f) => f.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const [id, t] of this.pops) t - dt <= 0 ? this.pops.delete(id) : this.pops.set(id, t - dt);
    this.shaking *= Math.max(0, 1 - 9 * dt);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      // un anneau de carrés : la vague de choc reste dans la grille de pixels
      const d = 3 + (r.reach - 3) * (1 - (1 - t) ** 2);
      const n = 20;
      const s = PX * (3 - 2 * t);
      ctx.globalAlpha = 1 - t * t;
      ctx.fillStyle = r.color;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        ctx.fillRect(r.x + Math.cos(a) * d - s / 2, r.y + Math.sin(a) * d * 0.72 - s / 2, s, s);
      }
    }
    for (const p of this.parts) {
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x / PX) * PX, Math.round(p.y / PX) * PX, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const f of this.floats) {
      const t = 1 - f.life / f.max;
      const scale = t < 0.14 ? 0.6 + (t / 0.14) * 0.6 : 1.2 - Math.min(1, (t - 0.14) / 0.12) * 0.2;
      ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      ctx.font = `700 ${f.size * scale}px ${FONT_NUM}`;
      ctx.lineWidth = f.size * 0.32;
      ctx.strokeStyle = INK;
      const y = f.y - 7 * (1 - (1 - t) ** 2);
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, y);
    }
    ctx.globalAlpha = 1;
  }
}
