import { WaySetup } from "../../ai/Chooser";
import { useAi, useAiRecheck } from "../../ai/store";
import { WAYS } from "../../ai/ways";
import { SettingRow, SettingsGroup } from "./parts";

/** How Rig's AI runs on this device: the way in use, where it stands and what it needs, and Change for another. */
export function AiSection() {
  const { store, state } = useAi();
  const mode = state.mode;
  useAiRecheck(store, mode ?? null);
  if (!store) return null;
  if (!mode) {
    return (
      <SettingsGroup>
        <SettingRow id="ai-now" title="Not chosen yet" body="Rig works as usual until you choose. Ask, manuals and game checks say how to set it up.">
          {mode === null && <button type="button" className="btn sm" onClick={() => store.openPicker()}>Choose</button>}
        </SettingRow>
      </SettingsGroup>
    );
  }
  return (
    <SettingsGroup>
      <SettingRow id="ai-now" title={WAYS[mode].runs} body={WAYS[mode].line}>
        <button type="button" className="btn ghost sm" onClick={() => store.openPicker()}>Change</button>
      </SettingRow>
      <div className="ai-setup ai-set" role="group" aria-labelledby="ai-now">
        <WaySetup mode={mode} store={store} state={state} lead />
      </div>
    </SettingsGroup>
  );
}
