"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./GiftBox.module.css";

// One of these is picked at random each time the gift is opened.
// Edit freely: they're short on purpose, they show in a small card.
const NOTES = [
  "Maligayang Pasko! Thanks for unwrapping this far down the page.",
  "Fortune: your next build passes on the first try. (No refunds.)",
  "Kain na! Noche Buena is served. Go eat, the code can wait.",
  "Good design is a gift you don't notice you received.",
  "Your 2027 backlog is already shorter than you think. Rest a little.",
  "Hot take: the best feature you ship this year is a nap.",
  "Somewhere, a parol is lit just for you. ✨",
  "Achievement unlocked: opened a present on a portfolio.",
  "May your merges be clean and your Christmas dinner messy.",
  "Plot twist: the real gift was the snowballs you threw along the way.",
  "Wishing you lechon-level happiness this season.",
  "Simbang Gabi done? Then your wish is officially queued.",
  "It's not a bug, it's a snow feature.",
  "Merry Christmas and a happy new year, from Manila with love.",
];

function pick(previous: number) {
  let next = previous;
  while (next === previous) next = Math.floor(Math.random() * NOTES.length);
  return next;
}

// A wrapped present resting on the snow drift in the bottom corner. Opening
// it pops the lid (shaking off its snow) and shows a random note; hitting it
// with a snowball opens it too.
export function GiftBox() {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(-1);
  const [round, setRound] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);
  const noteId = useId();

  function unwrap() {
    setNote((n) => pick(n));
    setRound((r) => r + 1);
    setOpen(true);
    if (ref.current) {
      window.dispatchEvent(new CustomEvent("snowfall:shake", { detail: { el: ref.current } }));
    }
  }

  function toggle() {
    if (open) setOpen(false);
    else unwrap();
  }

  // Kept in a ref so the snowball listener always sees the latest state.
  const onHit = useRef(() => {});
  useEffect(() => {
    onHit.current = () => {
      if (!open) unwrap();
    };
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const hit = () => onHit.current();
    el.addEventListener("snowball-hit", hit);
    return () => el.removeEventListener("snowball-hit", hit);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return createPortal(
    <div className={styles.corner} data-snow-rider>
      {open && note >= 0 && (
        <div key={round} id={noteId} className={styles.note} role="status">
          <span className={styles.kicker}>From under the tree</span>
          <p className={styles.text}>{NOTES[note]}</p>
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={unwrap}>
              Open another
            </button>
            <button type="button" className={styles.action} onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
      <button
        ref={ref}
        type="button"
        className={styles.gift}
        data-open={open || undefined}
        data-no-snow={open || undefined}
        aria-label={open ? "Close the gift" : "Open a gift"}
        aria-expanded={open}
        aria-controls={open ? noteId : undefined}
        title={open ? undefined : "Open me"}
        onClick={toggle}
      >
        <svg viewBox="0 0 64 60" aria-hidden="true">
          <g className={styles.body}>
            <rect x="8" y="24" width="48" height="34" rx="2" fill="#c4313d" />
            <rect x="8" y="24" width="48" height="34" rx="2" fill="url(#gift-shade)" />
            <rect x="28" y="24" width="8" height="34" fill="#d4a943" />
          </g>
          <g className={styles.lid}>
            {/* the lid is where snow settles */}
            <rect x="5" y="16" width="54" height="10" rx="2" fill="#e5525c" data-snow />
            <rect x="28" y="16" width="8" height="10" fill="#e6c67a" />
            <path d="M32 16c-4-9-15-11-15-4 0 4 8 5 15 4Z" fill="#d4a943" />
            <path d="M32 16c4-9 15-11 15-4 0 4-8 5-15 4Z" fill="#d4a943" />
            <circle cx="32" cy="15.5" r="3" fill="#e6c67a" />
          </g>
          <defs>
            <linearGradient id="gift-shade" x1="0" x2="1">
              <stop offset="0" stopColor="#000" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity="0.25" />
            </linearGradient>
          </defs>
        </svg>
      </button>
    </div>,
    document.body
  );
}
