"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Plays each `[data-sheet]` once as it scrolls into view. Everything is visible without JavaScript:
 * only sheets still below the screen are "armed" (hidden) first, so nothing can stay blank.
 */
export function useSheetReveal(root: RefObject<HTMLElement | null>) {
  useIsoLayoutEffect(() => {
    if (!root.current || reducedMotion() || !("IntersectionObserver" in window)) return undefined;
    const sheets = [...root.current.querySelectorAll<HTMLElement>("[data-sheet]")]
      .filter((sheet) => sheet.getBoundingClientRect().top > window.innerHeight * 0.85);
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        // Also reveal sheets that were jumped past, e.g. from the index or a link.
        if (!entry.isIntersecting && entry.boundingClientRect.top > 0) return;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -14% 0px" });
    sheets.forEach((sheet) => {
      sheet.classList.add("is-armed");
      observer.observe(sheet);
    });
    return () => {
      observer.disconnect();
      sheets.forEach((sheet) => sheet.classList.remove("is-armed", "is-in"));
    };
  }, [root]);
}

/** A figure that counts up the first time it's seen. Screen readers always get the final value. */
export function CountUp({ value, format }: { value: number; format: (value: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  useEffect(() => {
    formatRef.current = format;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || reducedMotion() || !("IntersectionObserver" in window)) return undefined;
    let raf = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 900);
        element.textContent = formatRef.current(value * (1 - (1 - t) ** 3));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      element.textContent = formatRef.current(value);
    };
  }, [value]);
  return (
    <>
      <span ref={ref} aria-hidden="true">{format(value)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
