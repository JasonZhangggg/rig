/**
 * In place of a list or chart whose read failed: says it couldn't load, which isn't the same as having nothing, and
 * offers to try again. Sized like an empty chart, so the page doesn't jump when the read comes back.
 */
export function LoadFailed({ what, onRetry }: { /** "the readings", "the event log", "your games". */ what: string; onRetry: () => void }) {
  return (
    <div className="chart chart-empty lg-failed" role="alert">
      <div className="lg-failed-body">
        <p className="muted">Rig couldn't load {what} just now. Check the connection and try again.</p>
        <button type="button" className="btn sm" onClick={onRetry}>Try again</button>
      </div>
    </div>
  );
}
