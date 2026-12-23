// The Noche Buena portrait transition, drawn on a canvas laid over the
// photo: snow falls and piles up from the bottom until the photo is
// buried, the caller swaps the portrait underneath (onBuried), then the
// drift gives way and collapses out of the frame.

const COL = 2; // px per heightmap column

type Timing = { fill: number; hold: number };
const TIMING: Record<"in" | "out", Timing> = {
  in: { fill: 1350, hold: 160 },
  out: { fill: 700, hold: 90 },
};

type Flake = { x: number; y: number; r: number; vy: number; phase: number; sway: number };
type Chunk = { x: number; y: number; vx: number; vy: number; r: number; spin: number; life: number };

const smoothstep = (t: number) => t * t * (3 - 2 * t);

// Grain + glints baked once into a tile and laid over the drift.
let grainTile: HTMLCanvasElement | null = null;
function grain() {
  if (grainTile) return grainTile;
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const g = c.getContext("2d")!;
  for (let n = 0; n < 900; n++) {
    const blue = Math.random() < 0.6;
    g.fillStyle = blue ? `rgba(120, 150, 195, ${0.04 + Math.random() * 0.06})` : `rgba(255, 255, 255, ${0.2 + Math.random() * 0.3})`;
    g.beginPath();
    g.arc(Math.random() * 160, Math.random() * 160, 0.4 + Math.random() * 0.9, 0, Math.PI * 2);
    g.fill();
  }
  grainTile = c;
  return c;
}

export function playPortraitSnow(
  canvas: HTMLCanvasElement,
  phase: "in" | "out",
  onBuried: () => void,
  onDone: () => void
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    onBuried();
    onDone();
    return () => {};
  }

  const rect = canvas.getBoundingClientRect();
  const W = Math.max(1, rect.width);
  const H = Math.max(1, rect.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const scale = H / 420; // tuned on the 420px desktop card
  const { fill, hold } = TIMING[phase];
  const cols = Math.ceil(W / COL) + 1;
  const pile = new Float32Array(cols);
  const fallV = new Float32Array(cols);
  const fallDelay = new Float32Array(cols);
  const lump = new Float32Array(cols).map(() => Math.random());
  const flakes: Flake[] = [];
  const chunks: Chunk[] = [];
  const pattern = ctx.createPattern(grain(), "repeat");
  const sparkles = Array.from({ length: Math.round(18 * (W / 340)) }, () => ({
    x: Math.random() * W,
    depth: 6 + Math.random() * 60 * scale,
    phase: Math.random() * Math.PI * 2,
  }));

  // Shifting, uneven snowfall: a few slow waves with random phases decide
  // where the snow piles up fastest, so mounds form and wander.
  const p = Array.from({ length: 6 }, () => Math.random() * Math.PI * 2);
  const heavier = (i: number, t: number) => {
    const x = i / cols;
    return (
      1 +
      0.16 * Math.sin(x * 4.3 + t * 0.0016 + p[0]) +
      0.09 * Math.sin(x * 9.1 - t * 0.0024 + p[1]) +
      0.04 * Math.sin(x * 19 + p[2])
    );
  };

  for (let i = 0; i < cols; i++) {
    const x = i / cols;
    // the collapse starts in a couple of places and spreads
    fallDelay[i] = 160 * (0.5 + 0.3 * Math.sin(x * 6.3 + p[3]) + 0.2 * Math.sin(x * 13 + p[4]));
  }

  // Snow slumps to its angle of repose (~38°), then a light diffusion pass
  // rounds every edge off, the way fresh powder settles.
  const smoothed = new Float32Array(cols);
  function relax(passes: number) {
    const limit = 0.8 * COL;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < cols - 1; i++) {
        const d = pile[i] - pile[i + 1];
        if (d > limit) {
          const m = (d - limit) / 2;
          pile[i] -= m;
          pile[i + 1] += m;
        } else if (-d > limit) {
          const m = (-d - limit) / 2;
          pile[i + 1] -= m;
          pile[i] += m;
        }
      }
    }
    for (let i = 0; i < cols; i++) {
      const l = pile[Math.max(0, i - 1)];
      const r = pile[Math.min(cols - 1, i + 1)];
      smoothed[i] = pile[i] * 0.6 + (l + r) * 0.2;
    }
    pile.set(smoothed);
  }

  function spawnFlake(): Flake {
    const r = (0.8 + Math.random() * 2.4) * Math.max(0.7, scale);
    return {
      x: Math.random() * W,
      y: -6 - Math.random() * 20,
      r,
      vy: (1.6 + r * 0.9 + Math.random()) * Math.max(0.8, scale),
      phase: Math.random() * Math.PI * 2,
      sway: 0.3 + Math.random() * 0.6,
    };
  }

  // the drift's surface, as points
  const surfaceY = (i: number) => H - pile[i];

  function traceSurface() {
    ctx!.moveTo(0, surfaceY(0));
    for (let i = 1; i < cols; i++) {
      const x0 = (i - 1) * COL;
      const x1 = i * COL;
      ctx!.quadraticCurveTo(x0, surfaceY(i - 1), (x0 + x1) / 2, (surfaceY(i - 1) + surfaceY(i)) / 2);
    }
    ctx!.lineTo(W, surfaceY(cols - 1));
  }

  function drawDrift(t: number) {
    let top = H;
    for (let i = 0; i < cols; i++) top = Math.min(top, surfaceY(i));
    if (top >= H - 0.5) return;

    // body, casting a soft shadow up onto the photo
    ctx!.save();
    ctx!.beginPath();
    traceSurface();
    ctx!.lineTo(W, H + 4);
    ctx!.lineTo(0, H + 4);
    ctx!.closePath();
    const body = new Path2D();
    // keep a copy of the outline for clipping
    body.moveTo(0, surfaceY(0));
    for (let i = 1; i < cols; i++) body.lineTo(i * COL, surfaceY(i));
    body.lineTo(W, H + 4);
    body.lineTo(0, H + 4);
    body.closePath();

    const g = ctx!.createLinearGradient(0, top, 0, H);
    g.addColorStop(0, "#fbfdff");
    g.addColorStop(0.35, "#edf3fa");
    g.addColorStop(1, "#cfdbea");
    ctx!.fillStyle = g;
    ctx!.shadowColor = "rgba(30, 45, 70, 0.28)";
    ctx!.shadowBlur = 14 * scale;
    ctx!.shadowOffsetY = -3;
    ctx!.fill();
    ctx!.restore();

    ctx!.save();
    ctx!.clip(body);
    // grain
    if (pattern) {
      ctx!.fillStyle = pattern;
      ctx!.fillRect(0, top - 10, W, H - top + 10);
    }
    // soft blue shading just under the crest, so the surface reads as a
    // rounded lip rather than a cut-out
    ctx!.lineJoin = "round";
    for (let k = 1; k <= 4; k++) {
      ctx!.save();
      ctx!.translate(0, k * 3.2 * scale);
      ctx!.beginPath();
      traceSurface();
      ctx!.strokeStyle = `rgba(118, 148, 192, ${0.07 - k * 0.012})`;
      ctx!.lineWidth = 5 * scale;
      ctx!.stroke();
      ctx!.restore();
    }
    // a few glints twinkling near the surface
    for (const s of sparkles) {
      const i = Math.min(cols - 1, Math.floor(s.x / COL));
      const y = surfaceY(i) + s.depth;
      if (y > H) continue;
      const a = Math.max(0, Math.sin(t * 0.008 + s.phase));
      ctx!.fillStyle = `rgba(255, 255, 255, ${a * 0.9})`;
      ctx!.beginPath();
      ctx!.arc(s.x, y, 0.6 + a * 0.9, 0, Math.PI * 2);
      ctx!.fill();
    }
    ctx!.restore();

    // a soft, slightly lumpy crest: small overlapping bumps
    ctx!.fillStyle = "#fbfdff";
    ctx!.beginPath();
    for (let i = 0; i < cols; i++) {
      if (pile[i] < 1) continue;
      const r = (1.1 + lump[i] * 1.3) * Math.max(0.75, scale);
      const x = i * COL;
      const y = surfaceY(i) + r * 0.8;
      ctx!.moveTo(x + r, y);
      ctx!.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx!.fill();
    // bright rim
    ctx!.beginPath();
    traceSurface();
    ctx!.strokeStyle = "rgba(255, 255, 255, 0.95)";
    ctx!.lineWidth = 1.2;
    ctx!.stroke();
  }

  function drawFlakes(t: number) {
    ctx!.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx!.shadowColor = "rgba(120, 150, 190, 0.6)";
    ctx!.shadowBlur = 2;
    ctx!.beginPath();
    for (const f of flakes) {
      const x = f.x + Math.sin(t * 0.004 + f.phase) * f.sway * 3;
      ctx!.moveTo(x + f.r, f.y);
      ctx!.arc(x, f.y, f.r, 0, Math.PI * 2);
    }
    ctx!.fill();
    ctx!.shadowBlur = 0;
  }

  function drawChunks() {
    for (const c of chunks) {
      ctx!.globalAlpha = Math.max(0, Math.min(1, c.life));
      ctx!.fillStyle = c.r > 2.5 ? "#f3f7fc" : "#ffffff";
      ctx!.beginPath();
      // a clump: three overlapping blobs, turning as it falls
      for (let k = 0; k < (c.r > 2.5 ? 3 : 1); k++) {
        const a = c.spin + k * 2.1;
        const ox = k ? Math.cos(a) * c.r * 0.55 : 0;
        const oy = k ? Math.sin(a) * c.r * 0.55 : 0;
        const rr = k ? c.r * 0.7 : c.r;
        ctx!.moveTo(c.x + ox + rr, c.y + oy);
        ctx!.arc(c.x + ox, c.y + oy, rr, 0, Math.PI * 2);
      }
      ctx!.fill();
    }
    ctx!.globalAlpha = 1;
  }

  let frame = 0;
  let start = 0;
  let last = 0;
  let buried = false;
  let collapseAt = 0;
  let filledMean = 0;
  const target = H + 18 * scale;

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    if (!start) start = last = now;
    const t = now - start;
    const dt = Math.min(40, now - last) / 16.67; // in 60fps frames
    last = now;

    if (!buried) {
      // the pile's average height follows an eased curve to fully buried,
      // distributed unevenly; the snowfall thickens as it goes
      const prog = Math.min(1, t / fill);
      const mean = target * smoothstep(prog) * (1 + 0.04 * prog);
      const add = mean - filledMean;
      filledMean = mean;
      if (add > 0) {
        let norm = 0;
        for (let i = 0; i < cols; i++) norm += heavier(i, t);
        norm /= cols;
        for (let i = 0; i < cols; i++) pile[i] += (add * heavier(i, t)) / norm;
      }
      // then top up any low spots so nothing of the old photo shows
      if (t > fill) {
        const k = Math.min(1, (t - fill) / hold);
        for (let i = 0; i < cols; i++) pile[i] += (Math.max(pile[i], target) - pile[i]) * k * 0.5;
      }
      relax(4);

      const rate = 3 + 9 * Math.min(1, t / fill);
      for (let n = 0; n < rate * dt * (W / 340); n++) flakes.push(spawnFlake());

      let lowest = Infinity;
      for (let i = 0; i < cols; i++) lowest = Math.min(lowest, pile[i]);
      if (t > fill && lowest >= H + 4) {
        buried = true;
        collapseAt = t + hold * 0.4;
        onBuried();
      }
    } else if (t >= collapseAt) {
      // the drift gives way: each column drops, accelerating, starting at
      // slightly different moments, shedding clumps and puffs off its crest
      const since = t - collapseAt;
      const g = 0.55 * scale * dt;
      let remaining = 0;
      for (let i = 0; i < cols; i++) {
        if (since < fallDelay[i] || pile[i] <= 0) {
          remaining += pile[i];
          continue;
        }
        fallV[i] += g;
        const before = pile[i];
        pile[i] = Math.max(0, pile[i] - fallV[i] * dt);
        remaining += pile[i];
        if (before > 0 && Math.random() < 0.05 * dt) {
          chunks.push({
            x: i * COL,
            y: H - before,
            vx: (Math.random() - 0.5) * 1.4,
            vy: fallV[i] * (0.6 + Math.random() * 0.5),
            r: (1.5 + Math.random() * 4) * Math.max(0.7, scale),
            spin: Math.random() * 6,
            life: 1.4,
          });
        }
      }
      relax(1);
      if (remaining <= 0.5 && chunks.length === 0 && flakes.length === 0) {
        cancelAnimationFrame(frame);
        ctx!.clearRect(0, 0, W, H);
        onDone();
        return;
      }
    }

    // falling flakes land on the drift and add a little to it
    for (let n = flakes.length - 1; n >= 0; n--) {
      const f = flakes[n];
      f.y += f.vy * dt;
      const i = Math.min(cols - 1, Math.max(0, Math.floor(f.x / COL)));
      if (f.y + f.r >= H - pile[i] && pile[i] > 0.5) {
        if (!buried) pile[i] += f.r * 0.25;
        flakes.splice(n, 1);
      } else if (f.y > H + 10) {
        flakes.splice(n, 1);
      }
    }
    for (let n = chunks.length - 1; n >= 0; n--) {
      const c = chunks[n];
      c.vy += 0.5 * scale * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.spin += 0.08 * dt;
      c.life -= 0.012 * dt;
      if (c.y - c.r > H || c.life <= 0) chunks.splice(n, 1);
    }

    ctx!.clearRect(0, 0, W, H);
    drawDrift(t);
    drawChunks();
    drawFlakes(t);
  }

  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, W, H);
  };
}
