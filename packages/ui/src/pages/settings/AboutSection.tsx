import { useActions } from "../../state";
import { rigVersion } from "../../version";
import { SettingRow, SettingsGroup } from "./parts";

/** Where Rig.log is, for when Windows won't open the folder. */
export const LOGS_FAILED = "Couldn't open the logs folder. Rig.log is in %LOCALAPPDATA%\\app.rig.desktop\\logs.";

export function AboutSection() {
  const { host, toast } = useActions();
  return (
    <SettingsGroup>
      <SettingRow title="Version" body={`Rig ${rigVersion}`} />
      {host.server && <SettingRow title="Server" body={`Signs in and syncs with ${host.server}`} />}
      {host.openLogs && (
        <SettingRow title="Logs" body="Send Rig.log along when something goes wrong.">
          <button className="btn sm ghost" type="button" onClick={() => void host.openLogs!().catch(() => toast(LOGS_FAILED))}>Open logs folder</button>
        </SettingRow>
      )}
    </SettingsGroup>
  );
}
