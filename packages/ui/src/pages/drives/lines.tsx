// The Storage page's lines: a whole line is the button that opens its sheet, a chevron at its end.

/** A few words on how something is doing. A dot and colour only when it needs a look. */
export interface State { text: string; tone?: "look" | "bad" }
export const StateWord = ({ id, s }: { id?: string; s: State }) => <span id={id} className={`st-state${s.tone ? ` is-${s.tone}` : ""}`}>{s.text}</span>;

export const Chevron = () => <svg className="st-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
