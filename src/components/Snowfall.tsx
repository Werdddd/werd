"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./Snowfall.module.css";

// Text surfaces: snow settles on the actual outline of the glyphs.
const TEXT_SURFACES = "h1, h2, h3";
// Box surfaces: snow settles on the flat top edge. Global classes only
// (CSS-module class names are hashed).
const BOX_SURFACES = ".card, .btn, img, [data-snow]";

const COL = 3; // px per heightmap column
const MAX_PILE = 16; // tallest a drift may grow on a box, px
const BRUSH = 22; // cursor brush radius, px
const INK_PAD = 12; // headroom above a line box for tall glyphs, px
const BOTTOM_MAX = 34; // deepest the drift along the bottom of the screen gets, px
const BOTTOM_MAX_SMALL = 22; // ... on small screens

const PACK_DELAY = 220; // hold this long (ms) before a press becomes a snowball
const PACK_MS = 900; // time to pack a snowball to full size
const BALL_MIN = 3;
const BALL_MAX = 10;
const SPLAT_LIFE = 420; // frames a splat lasts before it has melted away

type Flake = { x: number; y: number; r: number; vy: number; phase: number; sway: number };
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number };
type Ball = { x: number; y: number; vx: number; vy: number; r: number; spin: number; ignore: Set<Element> };
type Packing = { x: number; y: number; r: number; since: number };
type Splat = { x: number; docY: number; r: number; born: number; drops: { dx: number; dy: number; r: number }[] };

// One run of ground, relative to its element. `ground[i]` is how far below
// the line's top the surface sits in column i; NaN means nothing to land on
// (a gap between letters or words), so snow falls straight through.
// `cap[i]` is the most snow column i can hold: 0 on faces too steep for
// snow to cling to.
type Line = { dx: number; dy: number; width: number; height: number; ground: Float32Array; pile: Float32Array; cap: Float32Array };
type Profile = { key: string; lines: Line[]; max: number };
type Surface = { el: Element | null; left: number; top: number; width: number; height: number; max: number; ground: Float32Array; pile: Float32Array; cap: Float32Array };

const STEEP = COL; // a drop of more than one column's width: steeper than 45°

// Snow won't rest partway down a steep face (a neighbour well above it and
// one well below), nor at the foot of one that ends in a gap, like the leg
// of an "A". Valleys between two higher neighbours still fill up.
function capacity(ground: Float32Array, max: number) {
  const n = ground.length;
  const cap = new Float32Array(n);
  const at = (k: number) => (k < 0 || k >= n ? NaN : ground[k]);
  for (let j = 0; j < n; j++) {
    const g = ground[j];
    if (Number.isNaN(g)) continue;
    const l = at(j - 1);
    const r = at(j + 1);
    const wallL = g - l > STEEP;
    const wallR = g - r > STEEP;
    const dropL = Number.isNaN(l) || l - g > STEEP;
    const dropR = Number.isNaN(r) || r - g > STEEP;
    cap[j] = (wallL && dropR) || (wallR && dropL) ? 0 : max;
  }
  return cap;
}

let raster: CanvasRenderingContext2D | null = null;
function rasterContext(w: number, h: number) {
  if (!raster) raster = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!raster) return null;
  if (raster.canvas.width < w) raster.canvas.width = w;
  if (raster.canvas.height < h) raster.canvas.height = h;
  raster.clearRect(0, 0, raster.canvas.width, raster.canvas.height);
  return raster;
}

// Finds where every character of `el` was laid out (wrapping, letter-spacing
// and text-transform included), redraws those glyphs offscreen line by line,
// and reads back the top edge of the ink, column by column.
function traceText(el: Element, rect: DOMRect): Line[] {
  type Glyph = { ch: string; font: string; r: DOMRect };
  const glyphs: Glyph[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const fonts = new Map<Element, { font: string; upper: boolean; lower: boolean }>();

  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!parent) continue;
    let f = fonts.get(parent);
    if (!f) {
      const cs = getComputedStyle(parent);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      f = {
        font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
        upper: cs.textTransform === "uppercase",
        lower: cs.textTransform === "lowercase",
      };
      fonts.set(parent, f);
    }
    const text = node.data;
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r || r.width === 0) continue;
      const ch = f.upper ? text[i].toUpperCase() : f.lower ? text[i].toLowerCase() : text[i];
      glyphs.push({ ch, font: f.font, r });
    }
  }

  // group glyphs into visual lines
  const rows: { top: number; bottom: number; left: number; right: number; glyphs: Glyph[] }[] = [];
  for (const g of glyphs) {
    const mid = (g.r.top + g.r.bottom) / 2;
    let row = rows.find((l) => mid > l.top && mid < l.bottom);
    if (!row) {
      row = { top: g.r.top, bottom: g.r.bottom, left: g.r.left, right: g.r.right, glyphs: [] };
      rows.push(row);
    }
    row.top = Math.min(row.top, g.r.top);
    row.bottom = Math.max(row.bottom, g.r.bottom);
    row.left = Math.min(row.left, g.r.left);
    row.right = Math.max(row.right, g.r.right);
    row.glyphs.push(g);
  }

  const lines: Line[] = [];
  for (const row of rows) {
    const width = Math.ceil(row.right - row.left) + 2;
    const height = Math.ceil(row.bottom - row.top) + INK_PAD + 2;
    const ctx = rasterContext(width, height);
    if (!ctx) break;
    ctx.fillStyle = "#000";
    ctx.textBaseline = "alphabetic";
    for (const g of row.glyphs) {
      ctx.font = g.font;
      const m = ctx.measureText(g.ch);
      const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
      const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
      // the text's content area is centred in its rect; baseline sits at
      // the font's ascent below the content area's top
      const baseline = g.r.top + (g.r.height - (ascent + descent)) / 2 + ascent;
      ctx.fillText(g.ch, g.r.left - row.left, baseline - row.top + INK_PAD);
    }
    const data = ctx.getImageData(0, 0, width, height).data;
    const cols = Math.ceil(width / COL);
    const ground = new Float32Array(cols).fill(NaN);
    for (let c = 0; c < cols; c++) {
      let best = Infinity;
      for (let x = c * COL; x < Math.min(width, c * COL + COL); x++) {
        for (let y = 0; y < Math.min(height, best); y++) {
          if (data[(y * width + x) * 4 + 3] > 110) {
            best = y;
            break;
          }
        }
      }
      if (best !== Infinity) ground[c] = best - INK_PAD;
    }
    lines.push({
      dx: row.left - rect.left,
      dy: row.top - rect.top,
      width,
      height: height - INK_PAD,
      ground,
      pile: new Float32Array(cols),
      cap: new Float32Array(cols),
    });
  }
  return lines;
}

// Lets snow slump to its angle of repose: it slides toward any neighbour
// whose snow surface sits more than ~2px lower (glyph curves included),
// and spills off edges into gaps.
function relax(s: { ground: Float32Array; pile: Float32Array; cap: Float32Array }, from: number, to: number, passes = 2) {
  const { ground, pile, cap } = s;
  const n = pile.length;
  for (let pass = 0; pass < passes; pass++) {
    for (let j = Math.max(0, from); j <= Math.min(n - 1, to); j++) {
      if (pile[j] > cap[j]) pile[j] = cap[j]; // slides off a steep face
      if (pile[j] <= 0 || Number.isNaN(ground[j])) continue;
      for (const k of [j - 1, j + 1]) {
        if (k < 0 || k >= n || Number.isNaN(ground[k])) {
          if (pile[j] > 1.5) pile[j] -= (pile[j] - 1.5) * 0.5;
          continue;
        }
        const drop = ground[k] - pile[k] - (ground[j] - pile[j]);
        if (drop > 2) {
          const moved = Math.min(pile[j], (drop - 2) / 2);
          pile[j] -= moved;
          pile[k] = Math.min(cap[k], pile[k] + moved);
        }
      }
    }
  }
}

// Snow that falls across the page and actually lands on it: every surface
// keeps a heightmap of settled snow along its top edge (for headings, along
// the outline of the letters), snow drifts up along the bottom of the
// screen, the cursor (or a tap) brushes it off, and press-and-hold packs a
// snowball to throw.
export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const profiles = new WeakMap<Element, Profile>();
    let fontGeneration = 0;
    let surfaces: Surface[] = [];
    let flakes: Flake[] = [];
    const puffs: Puff[] = [];
    const balls: Ball[] = [];
    const splats: Splat[] = [];
    let packing: Packing | null = null;
    let bottom: Surface | null = null;
    let w = 0;
    let h = 0;
    let dirty = true;
    let frame = 0;
    let wind = 0;
    let t = 0;

    function spawn(anywhere: boolean): Flake {
      const r = 0.8 + Math.random() * 2.2;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10,
        r,
        vy: 0.35 + r * 0.32 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
        sway: 0.2 + Math.random() * 0.5,
      };
    }

    // The drift along the bottom of the screen: a surface like any other,
    // whose ground is the viewport's bottom edge. It starts as a thin layer
    // and builds up as snow keeps falling.
    function resizeBottom() {
      const cols = Math.ceil(w / COL) + 1;
      const max = w < 600 || h < 700 ? BOTTOM_MAX_SMALL : BOTTOM_MAX;
      const pile = new Float32Array(cols);
      if (bottom) {
        for (let i = 0; i < cols; i++) pile[i] = Math.min(max, bottom.pile[Math.floor((i / cols) * bottom.pile.length)]);
      } else {
        for (let i = 0; i < cols; i++) {
          pile[i] = max * (still ? 0.45 : 0.18) * (1 + Math.sin(i * 0.05) * 0.35 + Math.sin(i * 0.013 + 1) * 0.3);
        }
      }
      const ground = new Float32Array(cols);
      const cap = new Float32Array(cols).fill(max);
      bottom = { el: null, left: 0, top: h, width: w, height: 0, max, ground, pile, cap };
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas!.width = w * dpr;
      canvas!.height = h * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = still ? 0 : Math.min(240, Math.round(w / 7));
      while (flakes.length < target) flakes.push(spawn(true));
      flakes = flakes.slice(0, target);
      resizeBottom();
      dirty = true;
    }

    // Reduced motion: no falling snow, just a soft cap already in place.
    function seed(line: Line, max: number) {
      for (let i = 0; i < line.pile.length; i++) {
        if (!Number.isNaN(line.ground[i])) line.pile[i] = max * (0.35 + Math.sin(i * 0.21) * 0.08);
      }
      relax(line, 0, line.pile.length - 1, 6);
    }

    // The traced outline only changes when the element's size, text or
    // fonts do; scrolling just moves it, so it's cached per element.
    function profileFor(el: Element, rect: DOMRect, text: boolean): Profile {
      const key = text
        ? `${Math.round(rect.width)}x${Math.round(rect.height)}|${fontGeneration}|${el.textContent}`
        : `${Math.round(rect.width)}`;
      const cached = profiles.get(el);
      if (cached && cached.key === key) return cached;

      let lines: Line[];
      let max = MAX_PILE;
      if (text) {
        lines = traceText(el, rect);
        // a drift in proportion to the type: deep on the hero name, a
        // dusting on small headings
        max = Math.min(MAX_PILE, parseFloat(getComputedStyle(el).fontSize) * 0.22);
      } else {
        const cols = Math.ceil(rect.width / COL) + 1;
        lines = [{ dx: 0, dy: 0, width: rect.width, height: 0, ground: new Float32Array(cols), pile: new Float32Array(cols), cap: new Float32Array(cols) }];
        if (el.hasAttribute("data-snow")) max = Math.min(MAX_PILE, 8);
      }
      // keep whatever snow had already settled if the shape is unchanged
      lines.forEach((line, i) => {
        line.cap = capacity(line.ground, max);
        const old = cached?.lines[i];
        if (old && old.pile.length === line.pile.length) line.pile.set(old.pile);
        else if (still) seed(line, max);
      });
      const profile = { key, lines, max };
      profiles.set(el, profile);
      return profile;
    }

    function measure() {
      dirty = false;
      const next: Surface[] = [];
      const collect = (selector: string, text: boolean) => {
        document.querySelectorAll(selector).forEach((el) => {
          if (el.closest("[data-no-snow]")) return;
          const r = el.getBoundingClientRect();
          if (r.width < (text ? 8 : 24) || r.height < 8) return;
          if (r.bottom < -50 || r.top > h + 50) return;
          // nothing lands on content that hasn't faded in yet
          if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
          const p = profileFor(el, r, text);
          for (const line of p.lines) {
            next.push({
              el,
              left: r.left + line.dx,
              top: r.top + line.dy,
              width: line.width,
              height: text ? line.height : r.height,
              max: p.max,
              ground: line.ground,
              pile: line.pile,
              cap: line.cap,
            });
          }
        });
      };
      collect(TEXT_SURFACES, true);
      collect(BOX_SURFACES, false);
      if (bottom) next.push(bottom);
      surfaces = next;
      lift();
    }

    // Elements marked data-snow-rider (the gift) sit on top of the bottom
    // drift, rising as it grows.
    function lift() {
      if (!bottom) return;
      document.querySelectorAll<HTMLElement>("[data-snow-rider]").forEach((el) => {
        const r = el.getBoundingClientRect();
        const from = Math.max(0, Math.floor(r.left / COL));
        const to = Math.min(bottom!.pile.length - 1, Math.ceil(r.right / COL));
        let sum = 0;
        for (let i = from; i <= to; i++) sum += bottom!.pile[i];
        const depth = sum / Math.max(1, to - from + 1);
        el.style.setProperty("--snow-depth", `${(depth * 0.7).toFixed(1)}px`);
      });
    }

    function burst(x: number, y: number, count: number, speed: number) {
      if (still) return;
      for (let n = 0; n < count; n++) {
        const a = Math.random() * Math.PI * 2;
        const v = Math.random() * speed;
        puffs.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4, r: 0.8 + Math.random() * 1.8, life: 1 });
      }
    }

    function brush(x: number, y: number, vx: number, radius: number) {
      for (const s of surfaces) {
        if (x < s.left - radius || x > s.left + s.width + radius) continue;
        if (y < s.top - s.max - radius || y > s.top + s.height + radius) continue;
        const from = Math.max(0, Math.floor((x - radius - s.left) / COL));
        const to = Math.min(s.pile.length - 1, Math.ceil((x + radius - s.left) / COL));
        for (let i = from; i <= to; i++) {
          const amount = s.pile[i];
          if (amount < 0.3 || Number.isNaN(s.ground[i])) continue;
          const snowY = s.top + s.ground[i] - amount / 2;
          if (Math.abs(y - snowY) > radius) continue;
          // the bottom drift is only scuffed, never cleared to the floor
          s.pile[i] = s === bottom ? amount * 0.55 : 0;
          if (still) continue;
          const px = s.left + i * COL;
          const knocked = amount - s.pile[i];
          for (let n = 0; n < Math.min(3, Math.ceil(knocked / 4)); n++) {
            puffs.push({
              x: px,
              y: snowY - Math.random() * amount * 0.5,
              vx: vx * 0.25 + (Math.random() - 0.5) * 1.6,
              vy: -Math.random() * 1.8,
              r: 0.8 + Math.random() * 1.6,
              life: 1,
            });
          }
        }
      }
      if (puffs.length > 700) puffs.splice(0, puffs.length - 700);
      if (still) draw();
    }

    function deposit(s: Surface, x: number, amount: number, spread = 0) {
      const center = Math.floor((x - s.left) / COL);
      const cols = Math.max(0, Math.round(spread / COL));
      for (let i = center - cols; i <= center + cols; i++) {
        if (i < 0 || i >= s.pile.length || Number.isNaN(s.ground[i])) continue;
        const falloff = cols ? 1 - Math.abs(i - center) / (cols + 1) : 1;
        s.pile[i] = Math.min(s.cap[i], s.pile[i] + amount * falloff);
      }
      relax(s, center - cols - 6, center + cols + 6);
    }

    function splat(ball: Ball, x: number, y: number) {
      const drops = Array.from({ length: 7 }, () => {
        const a = Math.random() * Math.PI * 2;
        const d = ball.r * (0.9 + Math.random() * 0.9);
        return { dx: Math.cos(a) * d, dy: Math.sin(a) * d * 0.8, r: ball.r * (0.2 + Math.random() * 0.3) };
      });
      splats.push({ x, docY: y + window.scrollY, r: ball.r, born: t, drops });
      if (splats.length > 30) splats.shift();
      brush(x, y, ball.vx, ball.r * 2.6);
      burst(x, y, 14, 3 + ball.r * 0.3);
    }

    function stepBalls() {
      for (let b = balls.length - 1; b >= 0; b--) {
        const ball = balls[b];
        ball.vy += 0.42;
        ball.vx *= 0.995;
        ball.x += ball.vx;
        ball.y += ball.vy;
        ball.spin += ball.vx * 0.05;

        let hit: Surface | null = null;
        for (const s of surfaces) {
          if (s === bottom || (s.el && ball.ignore.has(s.el))) continue;
          if (ball.x < s.left || ball.x > s.left + s.width) continue;
          const i = Math.floor((ball.x - s.left) / COL);
          const g = s.ground[i];
          if (g === undefined || Number.isNaN(g)) continue;
          const top = s.top + g - s.pile[i];
          if (ball.y + ball.r >= top && ball.y - ball.r <= s.top + Math.max(s.height, 6)) {
            hit = s;
            break;
          }
        }
        if (hit) {
          splat(ball, ball.x, ball.y);
          hit.el?.dispatchEvent(new CustomEvent("snowball-hit", { bubbles: true }));
          balls.splice(b, 1);
          continue;
        }

        if (bottom && ball.vy > 0 && ball.x >= 0 && ball.x <= w) {
          const i = Math.min(bottom.pile.length - 1, Math.max(0, Math.floor(ball.x / COL)));
          if (ball.y + ball.r * 0.4 >= h - bottom.pile[i]) {
            deposit(bottom, ball.x, ball.r * 0.6, ball.r * 2);
            burst(ball.x, h - bottom.pile[i], 10, 2.5);
            balls.splice(b, 1);
            continue;
          }
        }
        if (ball.x < -60 || ball.x > w + 60 || ball.y > h + 60) balls.splice(b, 1);
      }
    }

    function step() {
      t += 1;
      wind = Math.sin(t / 400) * 0.45 + Math.sin(t / 97) * 0.15;

      for (let f = 0; f < flakes.length; f++) {
        const flake = flakes[f];
        const prevY = flake.y;
        flake.y += flake.vy;
        flake.x += wind * flake.r * 0.5 + Math.sin(t / 60 + flake.phase) * flake.sway;

        // Only the nearer, bigger flakes land; small ones drift past behind
        // the page for depth.
        if (flake.r > 1.5) {
          for (const s of surfaces) {
            if (flake.x < s.left || flake.x >= s.left + s.width) continue;
            const i = Math.floor((flake.x - s.left) / COL);
            const g = s.ground[i];
            if (g === undefined || Number.isNaN(g)) continue;
            const surfaceY = s.top + g - s.pile[i];
            if (prevY <= surfaceY && flake.y >= surfaceY) {
              // the bottom drift builds slowly so it never swallows the page
              s.pile[i] = Math.min(s.cap[i], s.pile[i] + flake.r * (s === bottom ? 0.3 : 0.55));
              relax(s, i - 6, i + 6);
              flakes[f] = spawn(false);
              break;
            }
          }
        }

        if (flakes[f] !== flake) continue;
        if (flake.y > h + 10) flakes[f] = spawn(false);
        else if (flake.x < -10) flake.x += w + 20;
        else if (flake.x > w + 10) flake.x -= w + 20;
      }

      for (let p = puffs.length - 1; p >= 0; p--) {
        const puff = puffs[p];
        puff.vy += 0.12;
        puff.vx *= 0.98;
        puff.x += puff.vx + wind * 0.4;
        puff.y += puff.vy;
        puff.life -= 0.008;
        if (puff.life <= 0 || puff.y > h + 10) puffs.splice(p, 1);
      }

      stepBalls();
      for (let s = splats.length - 1; s >= 0; s--) {
        if (t - splats[s].born > SPLAT_LIFE) splats.splice(s, 1);
      }
      if (packing) packing.r = Math.min(BALL_MAX, BALL_MIN + ((performance.now() - packing.since) / PACK_MS) * (BALL_MAX - BALL_MIN));
    }

    // Traces each contiguous run of settled snow: along the snow's surface,
    // then back along the ground it rests on.
    function tracePile(s: Surface) {
      const { ground, pile } = s;
      const n = pile.length;
      let i = 0;
      while (i < n) {
        if (pile[i] < 0.3 || Number.isNaN(ground[i])) {
          i++;
          continue;
        }
        const a = i;
        while (i < n && pile[i] >= 0.3 && !Number.isNaN(ground[i])) i++;
        const b = i - 1;
        const x = (c: number) => Math.min(s.left + c * COL, s.left + s.width);
        ctx!.moveTo(x(a), s.top + ground[a] + 1);
        for (let c = a; c <= b; c++) ctx!.lineTo(x(c) + COL / 2, s.top + ground[c] - pile[c]);
        ctx!.lineTo(x(b + 1), s.top + ground[b] + 1);
        for (let c = b; c >= a; c--) ctx!.lineTo(x(c) + COL / 2, s.top + ground[c] + 1);
        ctx!.closePath();
      }
    }

    function drawBall(x: number, y: number, r: number, spin: number) {
      const g = ctx!.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.7, "#eef4fc");
      g.addColorStop(1, "#c9d8ec");
      ctx!.fillStyle = g;
      ctx!.beginPath();
      ctx!.arc(x, y, r, 0, Math.PI * 2);
      ctx!.fill();
      // a couple of packed-snow dimples so the spin reads
      ctx!.fillStyle = "rgba(170, 190, 220, 0.5)";
      for (let k = 0; k < 2; k++) {
        const a = spin + k * 2.4;
        ctx!.beginPath();
        ctx!.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.16, 0, Math.PI * 2);
        ctx!.fill();
      }
    }

    function draw() {
      ctx!.clearRect(0, 0, w, h);

      // splats, melting: they fade and slowly slide down
      const scrollY = window.scrollY;
      for (const s of splats) {
        const age = t - s.born;
        const fade = age < SPLAT_LIFE * 0.5 ? 1 : 1 - (age - SPLAT_LIFE * 0.5) / (SPLAT_LIFE * 0.5);
        const sag = age * 0.02;
        const y = s.docY - scrollY + sag;
        if (y < -40 || y > h + 40) continue;
        ctx!.globalAlpha = Math.max(0, fade) * 0.92;
        ctx!.fillStyle = "#f4f8ff";
        ctx!.beginPath();
        ctx!.ellipse(s.x, y, s.r * 1.25, s.r, 0, 0, Math.PI * 2);
        for (const d of s.drops) {
          ctx!.moveTo(s.x + d.dx + d.r, y + d.dy + sag * 0.5);
          ctx!.arc(s.x + d.dx, y + d.dy + sag * 0.5, d.r, 0, Math.PI * 2);
        }
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;

      // settled drifts
      ctx!.fillStyle = "#f4f8ff";
      ctx!.shadowColor = "rgba(180, 210, 255, 0.55)";
      ctx!.shadowBlur = 6;
      ctx!.beginPath();
      for (const s of surfaces) {
        if (s.top + s.height < -s.max || s.top > h + s.max) continue;
        tracePile(s);
      }
      ctx!.fill();
      ctx!.shadowBlur = 0;

      // falling flakes + brushed-off puffs
      ctx!.beginPath();
      for (const f of flakes) {
        ctx!.moveTo(f.x + f.r, f.y);
        ctx!.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      }
      ctx!.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx!.fill();
      for (const p of puffs) {
        ctx!.globalAlpha = Math.max(0, p.life);
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;

      // snowballs in flight, and the one being packed (it trembles)
      ctx!.shadowColor = "rgba(0, 0, 0, 0.35)";
      ctx!.shadowBlur = 8;
      ctx!.shadowOffsetY = 3;
      for (const b of balls) drawBall(b.x, b.y, b.r, b.spin);
      if (packing) {
        const j = packing.r >= BALL_MAX ? 0 : 0.8;
        drawBall(packing.x + (Math.random() - 0.5) * j, packing.y + (Math.random() - 0.5) * j, packing.r, t * 0.05);
      }
      ctx!.shadowBlur = 0;
      ctx!.shadowOffsetY = 0;
    }

    function tick() {
      frame = requestAnimationFrame(tick);
      if (dirty) measure();
      step();
      draw();
    }

    // — snowballs: press and hold to pack, drag and release to throw —
    // A short click stays a click. Only once the hold passes PACK_DELAY
    // does it become a snowball, and then the click that would follow the
    // release is swallowed.
    let holdTimer = 0;
    let downAt: { x: number; y: number } | null = null;
    let swallowClickUntil = 0;
    const trail: { x: number; y: number; t: number }[] = [];
    const root = document.documentElement;

    function startPacking() {
      if (!downAt) return;
      packing = { x: downAt.x, y: downAt.y, r: BALL_MIN, since: performance.now() };
      root.setAttribute("data-packing", "");
      window.getSelection()?.removeAllRanges();
    }

    function throwBall() {
      if (!packing) return;
      const now = performance.now();
      const recent = trail.filter((p) => now - p.t < 90);
      let vx = 0;
      let vy = 0;
      if (recent.length >= 2) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const dt = Math.max(8, b.t - a.t);
        vx = ((b.x - a.x) / dt) * 16;
        vy = ((b.y - a.y) / dt) * 16;
      }
      const speed = Math.hypot(vx, vy);
      if (speed < 2.5) {
        // no flick: a gentle lob
        vx = (Math.random() - 0.5) * 5;
        vy = -8;
      } else if (speed > 38) {
        vx = (vx / speed) * 38;
        vy = (vy / speed) * 38;
      }
      // don't splat on whatever it was packed on top of
      const ignore = new Set<Element>();
      for (const s of surfaces) {
        if (s.el && packing.x >= s.left && packing.x <= s.left + s.width && packing.y >= s.top - s.max && packing.y <= s.top + s.height) {
          ignore.add(s.el);
        }
      }
      balls.push({ x: packing.x, y: packing.y, vx, vy, r: packing.r, spin: 0, ignore });
      packing = null;
      root.removeAttribute("data-packing");
      swallowClickUntil = now + 400;
    }

    let last: { x: number; y: number } | null = null;
    function onPointerMove(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      const vx = last ? e.clientX - last.x : 0;
      last = { x: e.clientX, y: e.clientY };
      trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (trail.length > 12) trail.shift();
      if (packing) {
        packing.x = e.clientX;
        packing.y = e.clientY;
        return;
      }
      if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) {
        window.clearTimeout(holdTimer);
        downAt = null;
      }
      brush(e.clientX, e.clientY, vx, BRUSH);
    }
    function onPointerDown(e: PointerEvent) {
      brush(e.clientX, e.clientY, 0, BRUSH * 1.6);
      if (still || e.pointerType === "touch" || e.button !== 0) return;
      downAt = { x: e.clientX, y: e.clientY };
      window.clearTimeout(holdTimer);
      holdTimer = window.setTimeout(startPacking, PACK_DELAY);
    }
    function onPointerUp() {
      window.clearTimeout(holdTimer);
      downAt = null;
      throwBall();
    }
    function onClick(e: MouseEvent) {
      if (performance.now() < swallowClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        swallowClickUntil = 0;
      }
    }
    // dragging a link or image would otherwise start a native drag and
    // cancel the throw
    function onDragStart(e: DragEvent) {
      if (packing) e.preventDefault();
    }
    // Lets other components knock the snow off themselves (the gift's lid).
    function onShake(e: Event) {
      const el = (e as CustomEvent<{ el: Element }>).detail?.el;
      if (!el) return;
      const r = el.getBoundingClientRect();
      for (let x = r.left; x <= r.right; x += BRUSH) brush(x, r.top - 4, (Math.random() - 0.5) * 6, BRUSH);
    }
    function onLayoutChange() {
      dirty = true;
      if (still) requestAnimationFrame(() => { measure(); draw(); });
    }
    function onResize() {
      resize();
      onLayoutChange();
    }

    // Web fonts swapping in reshape every heading: retrace them.
    let alive = true;
    document.fonts?.ready.then(() => {
      if (!alive) return;
      fontGeneration++;
      onLayoutChange();
    });

    resize();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onLayoutChange, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("click", onClick, true);
    window.addEventListener("dragstart", onDragStart);
    window.addEventListener("snowfall:shake", onShake);
    // Content reveals/animates in, so re-measure periodically as well.
    const remeasure = window.setInterval(onLayoutChange, 800);

    if (still) {
      measure();
      draw();
    } else {
      frame = requestAnimationFrame(tick);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      window.clearInterval(remeasure);
      window.clearTimeout(holdTimer);
      root.removeAttribute("data-packing");
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onLayoutChange);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("dragstart", onDragStart);
      window.removeEventListener("snowfall:shake", onShake);
    };
  }, []);

  return createPortal(
    <>
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      <div className={styles.lights} aria-hidden="true" data-no-snow />
    </>,
    document.body
  );
}
