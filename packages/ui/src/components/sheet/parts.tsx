import type { CSSProperties } from "react";

/** Down, or up once open. */
export const Down = () => <svg className="ps-down" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" /></svg>;
export const Tick = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg>;
export const Dash = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M4.5 8h7" /></svg>;
export const LookMark = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 2.5 14 13H2zM8 6.5v3M8 11.2v.1" /></svg>;
export const Glass = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>;
export const Camera = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 5h2.2l1-1.7h4.6l1 1.7h2.2v7.5h-11z" /><circle cx="8" cy="8.5" r="2.1" /></svg>;

/** The place of a value on its way, as wide as one might be. */
export const ShimmerLine = ({ id }: { id: string }) => <span className="ph ph-line" aria-hidden="true" style={{ "--w": `${56 + (id.length * 13) % 44}px`, display: "inline-block", margin: 0 } as CSSProperties} />;
