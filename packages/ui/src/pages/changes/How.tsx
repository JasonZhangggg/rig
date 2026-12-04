/** Beside the list: how a change goes, in four short steps. The same rules hold for every change Rig makes. */
export function HowChanges() {
  return (
    <aside className="ch-how" aria-labelledby="ch-how-h">
      <h2 id="ch-how-h" className="plain-h">How changes work</h2>
      <ol>
        <li>Rig shows the change next to your settings as they are now.</li>
        <li>It waits for your yes before it touches anything.</li>
        <li>It saves your old settings, makes the change, then checks it worked.</li>
        <li>Undo puts the old settings back. When a change can't be undone, Rig says so before you say yes.</li>
      </ol>
    </aside>
  );
}
