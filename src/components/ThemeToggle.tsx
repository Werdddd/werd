"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import styles from "./ThemeToggle.module.css";
import { DoomRitual, DoomSeal } from "./DoomRitual";
import { Snowfall } from "./Snowfall";
import { GiftBox } from "./GiftBox";

type ThemeMode = "light" | "dark" | "doom" | "xmas";

const STORAGE_KEY = "theme";
const UNLOCK_KEY = "doom-unlocked";

const options: { mode: ThemeMode; label: string }[] = [
  { mode: "light", label: "Use light theme" },
  { mode: "dark", label: "Use dark theme" },
  { mode: "xmas", label: "Use Noche Buena theme" },
  { mode: "doom", label: "Use Doomsday theme" },
];

const GREETED_KEY = "xmas-greeted";

// The Filipino Christmas season, trimmed: Dec 1 through Three Kings (Jan 6).
// Keep in sync with the inline theme script in layout.tsx.
function isChristmasSeason(now = new Date()) {
  const m = now.getMonth();
  return m === 11 || (m === 0 && now.getDate() <= 6);
}

// Secret ways in: the Konami code, typing "doom", or rapid-tapping the
// dark-theme button (for touch devices with no keyboard).
const KONAMI = [
  "arrowup", "arrowup", "arrowdown", "arrowdown",
  "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a",
];
const SECRET_WORD = "doom";
const TAPS_TO_UNLOCK = 5;
const TAP_WINDOW_MS = 1500;

function applyTheme(mode: ThemeMode) {
  document.documentElement.setAttribute("data-theme", mode);
}

// Traces a faceted polygon — like a camera aperture — collapsed to a point
// at (cx, cy) and rotated by `rotationDeg`.
function iris(cx: number, cy: number, radius: number, rotationDeg: number, blades = 9) {
  const points: string[] = [];
  for (let i = 0; i < blades; i++) {
    const angle = (Math.PI * 2 * i) / blades + (rotationDeg * Math.PI) / 180;
    points.push(`${cx + Math.cos(angle) * radius}px ${cy + Math.sin(angle) * radius}px`);
  }
  return `polygon(${points.join(", ")})`;
}

// Spins an aperture open from (x, y) to reveal the new theme, blades
// unfurling and rotating like a lens iris. Doomsday gets a slower, heavier
// six-blade iris that twists further. Falls back to an instant swap where
// the View Transitions API or motion is unavailable.
function revealThemeFrom(x: number, y: number, next: ThemeMode) {
  const doom = next === "doom";
  // Noche Buena opens as a twelve-point snowflake that spins a full sixth.
  const blades = doom ? 6 : next === "xmas" ? 12 : 9;
  // Inflate past the exact corner distance: a polygon's flat edges fall
  // short of its own vertex radius, so a plain hypot() would clip corners.
  // Fewer blades means flatter edges, so inflate more.
  const radius =
    (doom ? 1.3 : 1.15) *
    Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

  document.documentElement.animate(
    {
      clipPath: [
        iris(x, y, 0, 0, blades),
        iris(x, y, radius, doom ? 150 : next === "xmas" ? 60 : 55, blades),
      ],
    },
    {
      duration: doom ? 1100 : 700,
      easing: doom ? "cubic-bezier(0.7, 0, 0.2, 1)" : "cubic-bezier(0.22, 1, 0.36, 1)",
      pseudoElement: "::view-transition-new(root)",
    }
  );
}

function canAnimate() {
  return (
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Briefly flags the document so globals.css can play the activation surge.
function surge() {
  const root = document.documentElement;
  root.setAttribute("data-doom-surge", "");
  window.setTimeout(() => root.removeAttribute("data-doom-surge"), 1400);
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("light");
  const [unlocked, setUnlocked] = useState(false);
  const [toast, setToast] = useState(false);
  const [ritual, setRitual] = useState(false);
  const [season, setSeason] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const taps = useRef<number[]>([]);

  // Read the persisted choice after mount only — the DOM's data-theme
  // attribute is already correct via the inline script in layout.tsx, this
  // just brings the toggle's own highlighted option in sync without risking
  // a server/client render mismatch.
  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    const inSeason = isChristmasSeason();
    setSeason(inSeason);
    if (stored === "light" || stored === "dark" || stored === "doom") {
      setMode(stored);
    } else if (inSeason) {
      // No saved choice (or a stale "xmas" from last season, which the
      // inline script also ignores): the season picks Noche Buena.
      setMode("xmas");
      applyTheme("xmas");
      if (localStorage.getItem(GREETED_KEY) !== String(new Date().getFullYear())) {
        localStorage.setItem(GREETED_KEY, String(new Date().getFullYear()));
        setGreeting(true);
      }
    }
    if (stored === "doom" || localStorage.getItem(UNLOCK_KEY) === "1") {
      setUnlocked(true);
    }
  }, []);

  function switchTo(next: ThemeMode, x: number, y: number) {
    localStorage.setItem(STORAGE_KEY, next);

    const current = document.documentElement.getAttribute("data-theme");
    const themeChanges = next !== current;

    if (!themeChanges || !canAnimate()) {
      setMode(next);
      applyTheme(next);
      return;
    }

    const transition = document.startViewTransition(() => {
      flushSync(() => setMode(next));
      applyTheme(next);
    });
    transition.ready.then(() => revealThemeFrom(x, y, next));
    if (next === "doom") transition.finished.then(surge);
  }

  // Doomsday is never just switched on: a seal is carved into the floor
  // first and the iris bursts out of it (see DoomRitual). Reduced-motion
  // users and browsers without View Transitions get the plain swap.
  function summon(x: number, y: number) {
    if (!canAnimate()) {
      switchTo("doom", x, y);
      return;
    }
    if (document.documentElement.getAttribute("data-theme") === "doom") return;
    setRitual(true);
  }

  // Kept in a ref so the global key listener always calls the latest
  // closure without re-subscribing on every render.
  const unlockRef = useRef<(x: number, y: number) => void>(() => {});
  useEffect(() => {
    unlockRef.current = (x, y) => {
      localStorage.setItem(UNLOCK_KEY, "1");
      setUnlocked(true);
      setToast(true);
      summon(x, y);
    };
  });

  useEffect(() => {
    let buffer: string[] = [];

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      buffer = [...buffer, event.key.toLowerCase()].slice(-KONAMI.length);

      const konami = KONAMI.every((k, i) => buffer[i] === k);
      const word = buffer.slice(-SECRET_WORD.length).join("") === SECRET_WORD;
      if (konami || word) {
        buffer = [];
        unlockRef.current(window.innerWidth / 2, window.innerHeight / 2);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(false), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!greeting) return;
    const id = window.setTimeout(() => setGreeting(false), 7000);
    return () => window.clearTimeout(id);
  }, [greeting]);

  function onSelect(next: ThemeMode, event: React.MouseEvent<HTMLButtonElement>) {
    const { clientX: x, clientY: y } = event;

    if (next === "dark" && !unlocked) {
      const now = event.timeStamp;
      taps.current = [...taps.current, now].filter((t) => now - t < TAP_WINDOW_MS);
      if (taps.current.length >= TAPS_TO_UNLOCK) {
        taps.current = [];
        unlockRef.current(x, y);
        return;
      }
    }

    if (next === "doom") summon(x, y);
    else switchTo(next, x, y);
  }

  const visible = options.filter(
    (o) => (o.mode !== "doom" || unlocked) && (o.mode !== "xmas" || season)
  );

  return (
    <>
      <div className={styles.group} role="radiogroup" aria-label="Theme">
        {visible.map(({ mode: m, label }) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            aria-label={label}
            title={label}
            className={styles.button}
            data-active={mode === m || undefined}
            data-mode={m}
            onClick={(event) => onSelect(m, event)}
            suppressHydrationWarning
          >
            {m === "light" && <SunIcon />}
            {m === "dark" && <MoonIcon />}
            {m === "xmas" && <ParolIcon />}
            {m === "doom" && <DoomIcon />}
          </button>
        ))}
      </div>
      {ritual && (
        <DoomRitual
          onIgnite={(x, y) => switchTo("doom", x, y)}
          onDone={() => setRitual(false)}
        />
      )}
      {mode === "doom" && <DoomSeal />}
      {mode === "xmas" && <Snowfall />}
      {mode === "xmas" && <GiftBox />}
      {greeting &&
        createPortal(
          <div className={`${styles.toast} ${styles.toastRaised}`} role="status" onClick={() => setGreeting(false)}>
            <span className={styles.toastKicker}>Maligayang Pasko</span>
            <span className={styles.toastTitle}>Noche Buena Mode</span>
            <span className={styles.toastBody}>Snow is settling on everything here. Brush it off with your cursor, or press and hold to pack a snowball and throw it. There's a gift in the corner, too.</span>
          </div>,
          document.body
        )}
      {toast &&
        createPortal(
          <div className={styles.toast} role="status" onClick={() => setToast(false)}>
            <span className={styles.toastKicker}>Easter egg unlocked</span>
            <span className={styles.toastTitle}>Doomsday Mode</span>
            <span className={styles.toastBody}>Avengers: Doomsday is out Dec 18. Switch back any time from the theme toggle.</span>
          </div>,
          document.body
        )}
    </>
  );
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </svg>
  );
}

// A parol: the Filipino star lantern, with its two trailing tassels.
function ParolIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 2.5l2.35 4.76 5.25.77-3.8 3.7.9 5.23L12 14.5l-4.7 2.46.9-5.23-3.8-3.7 5.25-.77Z" />
      <path d="M9.5 16.5 8 21.5M14.5 16.5l1.5 5" />
    </svg>
  );
}

// An iron faceplate: a faceted shield with two slit eyes.
function DoomIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 2.5 19.5 6v7.5L12 21.5 4.5 13.5V6Z" />
      <path d="M7.5 10.5h3M13.5 10.5h3M12 13.5v3" />
    </svg>
  );
}
