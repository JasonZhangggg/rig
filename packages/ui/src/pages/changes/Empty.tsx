import { useActions } from "../../state";

/** Changes with nothing in it yet. With fixes waiting above, their Review buttons are the next step, so this drops its own. */
export function NoChanges({ quiet }: { quiet: boolean }) {
  const { go } = useActions();
  return (
    <section className="empty-page">
      <p>No changes yet</p>
      {!quiet && <button className="btn" type="button" onClick={() => go("chat")}>Ask what to fix</button>}
    </section>
  );
}
