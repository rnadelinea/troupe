import { useEffect, useRef, useState } from "react";
import { calm } from "@/lib/motion";

/** A total that runs to its new value when it changes, and just stands there otherwise. */
export function useCount(value: number) {
  const [shown, setShown] = useState(value);
  const now = useRef(value);
  useEffect(() => {
    const from = now.current;
    if (from === value) return;
    if (calm() || document.hidden) {
      now.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, time - start) / 450);
      now.current = t === 1 ? value : Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(now.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}
