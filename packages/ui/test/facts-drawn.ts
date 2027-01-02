// What a person can reach of a part's facts: on its page as it opens, in each of its places once that's picked, and in each
// sheet the page opens. A fact in a place that isn't open counts only because the place was opened here and drew it.
import { act, fireEvent } from "@testing-library/react";

const closed = (el: Element) => !!el.closest('[aria-hidden="true"], [hidden], [inert]');
const closeSheets = () => { for (const x of document.querySelectorAll<HTMLElement>(".detail .dpop-x")) fireEvent.click(x); };

/** Each place's button over the facts, the last one (All) left out: it draws no fact the others don't. */
export const placeTabs = () => [...document.querySelectorAll<HTMLElement>('.lv-places [role="tab"]')].filter((b) => b.id !== "place-all");

/** The words of everything drawnFacts opened, for a check of how they're written. */
export const opened: string[] = [];

/** Everything drawn of each fact, by its id: the words of every element marked data-fact with it. */
export function drawnFacts(): Map<string, string> {
  const seen = new Map<string, string>(), pressed = new Set<Element>();
  opened.length = 0;
  const look = (at: ParentNode & Partial<Element>) => {
    opened.push(at.textContent ?? "");
    // A column or a card that says MHz once for all of its figures.
    for (const el of at.querySelectorAll<HTMLElement>('[aria-label*="MHz"] td, [data-col*="MHz"]')) opened.push(`${el.textContent} MHz`);
    for (const el of at.querySelectorAll<HTMLElement>("[data-fact]")) {
      // A drawing hides itself from a screen reader where buttons beside it say the same; its facts are the buttons'.
      if (closed(el)) continue;
      for (const id of el.dataset.fact!.split(" ")) { const bare = id.replace(/@.*/, ""); seen.set(bare, `${seen.get(bare) ?? ""} ${el.textContent}`); }
    }
  };
  const page = document.querySelector(".part-body") ?? document.body;
  const lookAll = () => {
    look(page);
    for (const b of page.querySelectorAll<HTMLElement>('button[aria-haspopup="dialog"]')) {
      if (closed(b) || pressed.has(b)) continue;
      pressed.add(b);
      act(() => { b.click(); });
      const sheet = document.querySelector(".detail");
      if (sheet) look(sheet);
      closeSheets();
    }
  };
  const places = placeTabs();
  if (!places.length) lookAll();
  for (const tab of places) { fireEvent.click(tab); lookAll(); }
  if (places.length) fireEvent.click(places[0]);
  return seen;
}
