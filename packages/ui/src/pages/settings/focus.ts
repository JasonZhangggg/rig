let sent: string | null = null;
/** Goes to a section of Settings ("#settings/ai"), picked in Settings itself. */
export const openSection = (id: string) => { sent = null; location.hash = `settings/${id}`; };
/** Goes there from another page or a search, for something in it. */
export const focusSection = (id: string) => { sent = id; location.hash = `settings/${id}`; };
/** Whether the section was opened for something in it, so what's folded away in it starts open. */
export const sentTo = (id: string) => sent === id;
