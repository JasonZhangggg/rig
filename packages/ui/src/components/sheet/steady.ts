// What applies right now, for a table's mark, held steady: a new one is marked once two readings in a row agree on it.
import { useEffect, useRef, useState } from "react";

/** Readings that keep saying something else than the mark, each another thing, before the newest is taken. */
const MOST = 5;

/** `reading`: the readings themselves, new with each one. Undefined where nothing says, and then nothing is marked. */
export function useSteady<T extends string | number>(value: T | undefined, reading: unknown): T | undefined {
  const [held, hold] = useState(value), last = useRef(value), off = useRef(0);
  useEffect(() => {
    off.current = value === held ? 0 : off.current + 1;
    if (value !== held && (value === last.current || held === undefined || off.current >= MOST)) { hold(value); off.current = 0; }
    last.current = value;
  }, [reading]); // eslint-disable-line react-hooks/exhaustive-deps
  return held;
}
