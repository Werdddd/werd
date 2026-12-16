"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import portfolio from "@/lib/portfolio-data";
import styles from "./HeroPortrait.module.css";

const DOOM_SRC = "/hero/andrew-doom.png";
const SIZES = "(max-width: 900px) 420px, 40vw";
const SLICES = 4;
const GLITCH_MS = { in: 1300, out: 650 };

// The hero portrait. In Doomsday Mode (html[data-theme="doom"]) an
// identically framed doom portrait replaces it. Which one shows is plain CSS
// on the theme attribute, so a page that loads already in Doomsday Mode just
// shows it. Only a *live* switch plays the capture glitch: a few sharp hits
// of torn bands and a green colour split, then a clean snap to the doom
// portrait.
export function HeroPortrait({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!el) return;

    let wasDoom = root.getAttribute("data-theme") === "doom";
    let timer = 0;

    const observer = new MutationObserver(() => {
      const isDoom = root.getAttribute("data-theme") === "doom";
      if (isDoom === wasDoom) return;
      wasDoom = isDoom;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const phase = isDoom ? "in" : "out";
      window.clearTimeout(timer);
      // Restart the keyframes even if a glitch is already running.
      el.removeAttribute("data-glitch");
      void el.offsetWidth;
      el.setAttribute("data-glitch", phase);
      timer = window.setTimeout(() => el.removeAttribute("data-glitch"), GLITCH_MS[phase]);
    });

    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div ref={ref} className={`${styles.portrait} ${className ?? ""}`}>
      <Image
        src="/hero/andrew-pic.JPG"
        alt={portfolio.name}
        fill
        sizes={SIZES}
        preload
        className={styles.image}
      />
      <div className={styles.doom} aria-hidden="true">
        <Image src={DOOM_SRC} alt="" fill sizes={SIZES} className={styles.doomImage} />
      </div>
      <div className={styles.slices} aria-hidden="true">
        {Array.from({ length: SLICES }, (_, i) => (
          <div key={i} className={styles.slice}>
            <Image src={DOOM_SRC} alt="" fill sizes={SIZES} className={styles.doomImage} />
          </div>
        ))}
      </div>
      <div className={styles.ghost} aria-hidden="true">
        <Image src={DOOM_SRC} alt="" fill sizes={SIZES} className={styles.doomImage} />
      </div>
      <div className={styles.glow} aria-hidden="true" />
    </div>
  );
}
