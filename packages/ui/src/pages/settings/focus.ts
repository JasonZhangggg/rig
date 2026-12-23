import { replaceHash } from "../../nav";

let sent: string | null = null;
/** To a section's address. From another page it's a step; between sections it isn't, so Back leaves Settings in one go. */
function go(id: string) {
  const to = `settings/${id}`;
  if (!/^#settings(\/|$)/.test(location.hash)) { location.hash = to; return; }
  replaceHash(to);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
/** Goes to a section of Settings ("#settings/ai"), picked in Settings itself. */
export const openSection = (id: string) => { sent = null; go(id); };
/** Goes there from another page or a search, for something in it. */
export const focusSection = (id: string) => { sent = id; go(id); };
/** Whether the section was opened for something in it, so what's folded away in it starts open. */
export const sentTo = (id: string) => sent === id;
