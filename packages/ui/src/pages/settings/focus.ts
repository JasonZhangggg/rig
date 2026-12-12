let pending: string | null = null;
const open = new Set<(id: string, glide: boolean) => void>();
/**
 * Asks Settings to open and scroll to a section (from search). When Settings is already on screen it jumps right
 * away, or with `glide` (a click in its sidebar) scrolls there smoothly; otherwise the section waits until Settings
 * next opens, and opens there at once.
 */
export const focusSection = (id: string, glide = false) => {
  if (open.size) { pending = null; open.forEach((f) => f(id, glide)); } else pending = id;
};
/** The section Settings was asked to open, read while it first renders. */
export const peekFocusSection = () => pending;
export const takeFocusSection = () => { const id = pending; pending = null; return id; };
/** Settings, while it's on screen, hears each section asked for. Returns the way to stop. */
export const onFocusSection = (f: (id: string, glide: boolean) => void) => { open.add(f); return () => { open.delete(f); }; };

// The section in view on Settings, so the Settings sidebar and the page's bar can mark it.
let inView: string | null = null;
const watchers = new Set<() => void>();
export const sectionInView = () => inView;
export const setSectionInView = (id: string | null) => { if (id !== inView) { inView = id; watchers.forEach((f) => f()); } };
export const onSectionInView = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
