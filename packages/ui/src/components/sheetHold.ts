// Keeps the side sheet (DetailSheet) open while something in it isn't finished: a change being made or undone, or a
// screen change that still asks to be kept. Whatever is under way says so itself, wherever in the sheet it is.
import { createContext, useContext, useEffect } from "react";

/** Adds a hold, and returns what lets go of it. Outside a sheet there's nothing to hold. */
export const SheetHold = createContext<(() => () => void) | null>(null);

/** Holds the sheet this is in for as long as `on`. */
export function useHoldSheet(on: boolean) {
  const hold = useContext(SheetHold);
  useEffect(() => (on ? hold?.() : undefined), [on, hold]);
}
