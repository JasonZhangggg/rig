import { NotificationSettings } from "../../components/NotificationSettings";
import { setRecordingNotice, useActions, useMachineWord, useRecordingNoticeOn } from "../../state";
import { SettingRow } from "./parts";

export function NotificationsSection() {
  const word = useMachineWord();
  const { client } = useActions();
  const recordingOn = useRecordingNoticeOn();
  return (
    <NotificationSettings desktop={client.kind === "desktop"}>
      {client.caps.local && (
        <SettingRow id="notify-recording" title="A recording finished" body={`When a recording on this ${word} is done.`}>
          <button type="button" className="switch set-toggle" role="switch" aria-checked={recordingOn} aria-labelledby="notify-recording" onClick={() => setRecordingNotice(!recordingOn)}><i /></button>
        </SettingRow>
      )}
    </NotificationSettings>
  );
}
