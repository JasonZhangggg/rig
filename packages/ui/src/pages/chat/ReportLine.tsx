/** Where Rig sent a change card's result back to its AI: one quiet line over the answer to it, never the person's words. */
export const ReportLine = ({ text, fresh }: { text: string; fresh: boolean }) => (
  <p className={`report-line${fresh ? " is-new" : ""}`}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 3v5.5h8.5M9.5 5.5l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
    <span>{text}</span>
  </p>
);
