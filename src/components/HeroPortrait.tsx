"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import portfolio from "@/lib/portfolio-data";
import styles from "./HeroPortrait.module.css";
import { playPortraitSnow } from "./portraitSnow";

const DOOM_SRC = "/hero/andrew-doom.png";
const SANTA_SRC = "/hero/andrew-santa.jpeg";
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
  const snowRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!el) return;

    let wasDoom = root.getAttribute("data-theme") === "doom";
    let wasXmas = root.getAttribute("data-theme") === "xmas";
    let timer = 0;
    let driftDelay = 0;
    let stopDrift = () => {};

    // Noche Buena's counterpart to the glitch: snow falls on the photo and
    // piles up until it's buried, the portrait swaps under the snow, then
    // the drift collapses out of the frame (see portraitSnow.ts). Leaving
    // plays it quicker, back to the regular one. data-drift holds the old
    // portrait in place until the photo is fully buried.
    function drift(phase: "in" | "out") {
      window.clearTimeout(driftDelay);
      stopDrift();
      el!.setAttribute("data-drift", phase);
      const run = () => {
        const canvas = snowRef.current;
        if (!canvas) {
          el!.removeAttribute("data-drift");
          return;
        }
        stopDrift = playPortraitSnow(
          canvas,
          phase,
          () => el!.removeAttribute("data-drift"),
          () => {}
        );
      };
      // "in" waits for the theme iris to reach the hero
      if (phase === "in") driftDelay = window.setTimeout(run, 250);
      else run();
    }

    const observer = new MutationObserver(() => {
      const isXmas = root.getAttribute("data-theme") === "xmas";
      if (isXmas !== wasXmas) {
        wasXmas = isXmas;
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) drift(isXmas ? "in" : "out");
      }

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
      window.clearTimeout(driftDelay);
      stopDrift();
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
      {/* Noche Buena: same framing, with the Santa hat. A live switch plays
          the snow-drift transition (data-drift, see HeroPortrait.module.css). */}
      <div className={styles.santa} aria-hidden="true">
        <Image src={SANTA_SRC} alt="" fill sizes={SIZES} className={styles.image} />
      </div>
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
      <canvas ref={snowRef} className={styles.snow} aria-hidden="true" />
    </div>
  );
}
