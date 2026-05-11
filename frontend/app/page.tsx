"use client";

import { useEffect, useRef, useState } from "react";

const RAMP = " .:-=+*#%@";
const MONO =
  "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export default function Home() {
  const [gridState, setGridState] = useState<{
    cols: number;
    rows: number;
    full: string[];
    order: number[];
  }>({
    cols: 0,
    rows: 0,
    full: [],
    order: [],
  });
  const [progress, setProgress] = useState(0);
  const measureRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const img = new Image();
    let cancelled = false;

    const build = () => {
      if (cancelled) return;
      if (!img.complete || !img.naturalWidth) return;
      const measure = measureRef.current;
      if (!measure) return;
      const rect = measure.getBoundingClientRect();
      const charW = rect.width / 20;
      const charH = rect.height;
      if (!charW || !charH) return;

      const padX = 32;
      const padY = 96;
      const availW = Math.max(0, window.innerWidth - padX * 2);
      const availH = Math.max(0, window.innerHeight - padY * 2);
      const c = Math.max(40, Math.floor(availW / charW));
      const r = Math.max(20, Math.floor(availH / charH));

      const logoAspect = img.naturalWidth / img.naturalHeight;
      let logoCols = c;
      let logoRows = Math.round((logoCols * charW) / (charH * logoAspect));
      if (logoRows > r) {
        logoRows = r;
        logoCols = Math.round((logoRows * charH * logoAspect) / charW);
      }
      if (logoCols < 4 || logoRows < 4) return;
      const offX = Math.floor((c - logoCols) / 2);
      const offY = Math.floor((r - logoRows) / 2);

      const canvas = document.createElement("canvas");
      canvas.width = logoCols;
      canvas.height = logoRows;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, logoCols, logoRows);
      ctx.drawImage(img, 0, 0, logoCols, logoRows);
      const data = ctx.getImageData(0, 0, logoCols, logoRows).data;

      const grid: string[] = new Array(c * r).fill(" ");
      const active: number[] = [];
      for (let y = 0; y < logoRows; y++) {
        for (let x = 0; x < logoCols; x++) {
          const i = (y * logoCols + x) * 4;
          const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
          const inv = 255 - brightness;
          if (inv < 30) continue;
          const ridx = Math.min(
            RAMP.length - 1,
            Math.floor((inv / 255) * RAMP.length),
          );
          const ch = RAMP[ridx];
          if (ch === " ") continue;
          const gi = (y + offY) * c + (x + offX);
          grid[gi] = ch;
          active.push(gi);
        }
      }
      shuffleInPlace(active, mulberry32(0xc0ffee));
      setGridState({
        cols: c,
        rows: r,
        full: grid,
        order: active,
      });
    };

    img.onload = build;
    img.src = "/smtpinfra-wordmark.svg";
    if (img.complete) build();

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(build, 150);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      if (resizeTimer) clearTimeout(resizeTimer);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const CYCLE_MS = 3500;
    const HOLD_MS = 1000;
    const TOTAL = CYCLE_MS + HOLD_MS;
    const tick = (now: number) => {
      const e = (now - start) % TOTAL;
      setProgress(e < CYCLE_MS ? e / CYCLE_MS : 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const { cols, rows, full, order } = gridState;
  const revealCount = Math.floor(progress * order.length);

  let out = "";
  if (cols && rows && full.length === cols * rows) {
    const visible = new Array(cols * rows).fill(" ");
    for (let i = 0; i < revealCount; i++) {
      const idx = order[i];
      visible[idx] = full[idx];
    }
    for (let y = 0; y < rows; y++) {
      out += visible.slice(y * cols, (y + 1) * cols).join("") + "\n";
    }
  }

  const pct = Math.floor(progress * 100);
  const BAR_LEN = 32;
  const filled = Math.floor((pct / 100) * BAR_LEN);
  const bar = "█".repeat(filled) + "░".repeat(BAR_LEN - filled);

  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center overflow-hidden"
      style={{ background: "#ffffff", color: "#000000", fontFamily: MONO }}
    >
      <style>{`
        @keyframes smtp-blink { 0%,49%{opacity:1} 50%,100%{opacity:0} }
        .smtp-blink { animation: smtp-blink 1s steps(1,end) infinite; }
      `}</style>
      <span
        ref={measureRef}
        aria-hidden
        style={{
          position: "absolute",
          left: -9999,
          top: 0,
          fontFamily: MONO,
          fontSize: 12,
          lineHeight: "12px",
          whiteSpace: "pre",
        }}
      >
        XXXXXXXXXXXXXXXXXXXX
      </span>
      <pre
        className="select-none"
        style={{
          fontFamily: MONO,
          fontSize: 12,
          lineHeight: "12px",
          letterSpacing: 0,
          margin: 0,
          color: "#000000",
        }}
      >
        {out}
      </pre>
      <div
        className="select-none"
        style={{
          marginTop: 24,
          fontFamily: MONO,
          fontSize: 12,
          lineHeight: "16px",
          color: "#000000",
        }}
      >
        [{bar}] {pct.toString().padStart(3, " ")}%
      </div>
      <div
        className="select-none"
        style={{
          marginTop: 4,
          fontFamily: MONO,
          fontSize: 11,
          lineHeight: "14px",
          letterSpacing: "0.18em",
          color: "#000000",
        }}
      >
        INITIALIZING SMTPINFRA<span className="smtp-blink">_</span>
      </div>
    </div>
  );
}
