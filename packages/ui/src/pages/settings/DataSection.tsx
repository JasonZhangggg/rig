import { useState } from "react";
import { exportFileName } from "@rig/core";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { SettingRow, SettingsGroup } from "./parts";

/** Hands the browser a file to save. */
function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataSection() {
  const word = useMachineWord();
  const { client, toast } = useActions();
  const data = { account: useAppSelector((c) => c.data.account) };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisPCOnly = client.kind === "desktop" && !data.account;

  const download = async () => {
    setBusy(true); setError(null);
    try {
      const out = await client.exportData!();
      const name = exportFileName();
      saveFile(name, JSON.stringify(out, null, 2));
      toast(`Saved ${name}.`);
    } catch (e) {
      setError(`Rig couldn't put the file together. ${e instanceof Error ? e.message : ""} Try Download again.`.replace(/\s+/g, " ").trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsGroup>
        <SettingRow title="Download my data"
        body={thisPCOnly
          ? `One file with this ${word}'s parts, settings, changes, readings and recordings.`
          : "One file with every PC on your account: parts, settings, changes, readings and recordings."}>
        <button className="btn sm ghost" type="button" aria-label={busy ? undefined : "Download my data"} onClick={download} disabled={busy}>{busy ? "Preparing…" : "Download"}</button>
        </SettingRow>
      </SettingsGroup>
      {error && <div className="callout warn" role="alert">{error}</div>}
    </>
  );
}
