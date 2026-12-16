"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./DoomRitual.module.css";

// Original rune shapes, drawn in a ~12×16 box centred on the origin. The
// ring repeats them in a scrambled order so it reads as an inscription.
const GLYPHS = [
  "M-4 -7H4M0 -7V7M-4 3L4 7",
  "M-4 -7L4 0L-4 7M4 -7V7",
  "M-4 7V-7L4 -3L-4 1",
  "M0 -7L4 0L0 7L-4 0ZM0 -3V3",
  "M-4 -7V7M4 -7V7M-4 0H4M-2 -4L2 -4",
  "M-4 -5L0 -7L4 -5M0 -7V7M-3 7H3",
  "M4 -7L-4 -1L4 5M-4 7H4",
  "M-4 -7L4 7M4 -7L-4 7M-4 0H-1",
];

const RUNE_COUNT = 36;

function starPath(points: number, step: number, r: number) {
  const parts: string[] = [];
  for (let i = 0; i <= points; i++) {
    const a = ((i * step) % points) * ((Math.PI * 2) / points) - Math.PI / 2;
    parts.push(`${i === 0 ? "M" : "L"}${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`);
  }
  return parts.join("") + "Z";
}

const STAR = starPath(7, 3, 146);
const INNER_STAR = starPath(4, 1, 58);
const TICKS = Array.from({ length: 72 }, (_, i) => {
  const a = (i / 72) * Math.PI * 2;
  const r1 = 96;
  const r2 = i % 6 === 0 ? 110 : 102;
  return `M${(Math.cos(a) * r1).toFixed(2)} ${(Math.sin(a) * r1).toFixed(2)}L${(Math.cos(a) * r2).toFixed(2)} ${(Math.sin(a) * r2).toFixed(2)}`;
}).join("");

// The engraved seal itself. `drawing` animates every stroke being carved in.
export function Sigil({ drawing = false, className }: { drawing?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      className={className}
      data-drawing={drawing || undefined}
      aria-hidden="true"
    >
      <g transform="translate(200 200)">
      <g className={styles.outer}>
        <circle r="190" pathLength={1} style={{ "--d": 0 } as React.CSSProperties} />
        <circle r="181" pathLength={1} style={{ "--d": 1 } as React.CSSProperties} />
        <circle r="148" pathLength={1} style={{ "--d": 2 } as React.CSSProperties} />
        {Array.from({ length: RUNE_COUNT }, (_, i) => (
          <path
            key={i}
            d={GLYPHS[(i * 5 + 3) % GLYPHS.length]}
            pathLength={1}
            transform={`rotate(${(i * 360) / RUNE_COUNT}) translate(0 -164)`}
            style={{ "--d": 3 + (i % 12) * 0.25 } as React.CSSProperties}
          />
        ))}
      </g>
      <g className={styles.inner}>
        <path d={STAR} pathLength={1} style={{ "--d": 4 } as React.CSSProperties} />
        <path d={TICKS} pathLength={1} style={{ "--d": 5 } as React.CSSProperties} />
        <circle r="96" pathLength={1} style={{ "--d": 5 } as React.CSSProperties} />
        <circle r="60" pathLength={1} style={{ "--d": 6 } as React.CSSProperties} />
        <path d={INNER_STAR} pathLength={1} style={{ "--d": 6.5 } as React.CSSProperties} />
        <circle r="14" pathLength={1} style={{ "--d": 7 } as React.CSSProperties} />
      </g>
      </g>
    </svg>
  );
}

type Placement = {
  /** seal centre, viewport px — the iris opens here */
  x: number;
  y: number;
  /** seal diameter before its perspective tilt */
  size: number;
  /** light column: width, and the y it rises to */
  columnWidth: number;
  columnTop: number;
  /** clip-path for the seal that cuts out the anchor's shape, so the back
   *  of the ring passes behind it; null when there's no anchor in view */
  occlude: string | null;
};

// Corner radius of the hero card's frame (HeroPhoto.module.css .cardFrame).
const ANCHOR_RADIUS = 18;

// An even-odd path, in the seal box's own pixel space: a huge rectangle
// (so the seal's glow is never clipped) minus a rounded rectangle where the
// anchor stands.
function occluder(rect: DOMRect, boxLeft: number, boxTop: number, boxSize: number) {
  const l = rect.left - boxLeft;
  const t = rect.top - boxTop;
  const r = l + rect.width;
  const b = t + rect.height;
  const k = Math.min(ANCHOR_RADIUS, rect.width / 2, rect.height / 2);
  const far = boxSize * 2;
  const outer = `M${-far} ${-far}H${far}V${far}H${-far}Z`;
  const card =
    `M${l + k} ${t}H${r - k}A${k} ${k} 0 0 1 ${r} ${t + k}` +
    `V${b - k}A${k} ${k} 0 0 1 ${r - k} ${b}` +
    `H${l + k}A${k} ${k} 0 0 1 ${l} ${b - k}` +
    `V${t + k}A${k} ${k} 0 0 1 ${l + k} ${t}Z`;
  return `path(evenodd, "${outer} ${card}")`;
}

// The seal is carved at the feet of whatever is marked [data-doom-anchor]
// (the hero portrait), so the light rises through it. If that isn't
// comfortably on screen (say the visitor has scrolled down), it falls back
// to a floor-level spot in the middle of the viewport.
function placeRitual(): Placement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const anchor = document.querySelector("[data-doom-anchor]");
  const rect = anchor?.getBoundingClientRect();

  if (rect && rect.width > 0 && rect.top > -rect.height * 0.3 && rect.bottom < vh - 24) {
    const x = rect.left + rect.width / 2;
    const y = rect.bottom;
    const size = Math.min(rect.width * 1.6, vw * 0.92);
    return {
      x,
      y,
      size,
      columnWidth: rect.width * 1.1,
      columnTop: Math.max(0, rect.top - 40),
      occlude: occluder(rect, x - size / 2, y - size / 2, size),
    };
  }

  return {
    x: vw / 2,
    y: vh * 0.68,
    size: Math.min(vw * 0.92, 760),
    columnWidth: Math.min(vw * 0.44, 340),
    columnTop: 0,
    occlude: null,
  };
}

// Full-screen summoning: the seal carves itself into the "floor", a column of
// green light rises from it, then `onIgnite` fires with the seal's centre so
// the theme iris can burst out of it. `onDone` fires once the seal has faded.
// Only ever mounted on the client, after a click or key press.
export function DoomRitual({
  onIgnite,
  onDone,
}: {
  onIgnite: (x: number, y: number) => void;
  onDone: () => void;
}) {
  const [place] = useState(placeRitual);
  const ignite = useRef(onIgnite);
  const done = useRef(onDone);
  useEffect(() => {
    ignite.current = onIgnite;
    done.current = onDone;
  });

  useEffect(() => {
    const t1 = window.setTimeout(() => ignite.current(place.x, place.y), 900);
    const t2 = window.setTimeout(() => done.current(), 3200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [place]);

  return createPortal(
    <div
      className={styles.stage}
      aria-hidden="true"
      // Its own view-transition group, so it stays live and above the iris
      // while the theme swaps underneath (see globals.css). Set inline:
      // CSS Modules would hash the name if it lived in the stylesheet.
      style={
        {
          viewTransitionName: "doom-ritual",
          "--x": `${place.x}px`,
          "--y": `${place.y}px`,
          "--size": `${place.size}px`,
          "--col-w": `${place.columnWidth}px`,
          "--col-top": `${place.columnTop}px`,
        } as React.CSSProperties
      }
    >
      {/* The seal stands behind the anchor (clipped around it); the light
          column and motes stay in front so the energy rises through it. */}
      <div className={styles.floor} style={{ clipPath: place.occlude ?? undefined }}>
        <Sigil drawing className={styles.seal} />
      </div>
      <div className={styles.column} />
      <div className={styles.motes}>
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ "--i": i } as React.CSSProperties} />
        ))}
      </div>
    </div>,
    document.body
  );
}

// The faint seal that stays engraved at the foot of the page while
// Doomsday Mode is on.
export function DoomSeal() {
  return createPortal(
    <div className={styles.residue} aria-hidden="true">
      <Sigil className={styles.residueSeal} />
    </div>,
    document.body
  );
}
