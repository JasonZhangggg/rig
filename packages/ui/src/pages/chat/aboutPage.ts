// The page the person was on when they went to Ask, offered on the message box as a chip they can take off.
import type { AskContext, StillPC } from "@rig/core";
import { LINK_PAGES } from "@rig/core";
import { askAbout } from "../../askAbout";
import { navLabel } from "../../components/Shell";
import type { AskFrom, UI } from "../../state";

const key = (f: AskFrom) => `${f.route}|${f.route === "pc" ? f.selected ?? "" : f.sub ?? ""}`;

/**
 * What the next question could be about, and its key, or null: from Home, Settings, Ask itself or the list of PCs
 * there's nothing to go on. Beside a page it's that page; on the Ask page, the one the person came from.
 */
export function pageAbout(ui: UI, pc: StillPC, word: string): { key: string; about: AskContext } | null {
  const from = ui.route === "chat" ? ui.askFrom : { route: ui.route, sub: ui.sub ?? ui.recordingId, selected: ui.selected };
  if (!from) return null;
  const k = key(from);
  if (ui.askAboutDone === k) return null;
  if (from.route === "pc") {
    const part = from.selected ? pc.parts?.[from.selected] : undefined;
    return part ? { key: k, about: askAbout.part(from.selected!, part) } : null;
  }
  const page = LINK_PAGES.find((p) => p === (from.route === "history" ? "logs" : from.route));
  if (!page || page === "overview" || page === "settings") return null;
  return { key: k, about: { kind: "page", page, label: navLabel(from.route, word), ...(from.sub && /^[A-Za-z0-9_-]{1,64}$/.test(from.sub) ? { sub: from.sub } : {}) } };
}
