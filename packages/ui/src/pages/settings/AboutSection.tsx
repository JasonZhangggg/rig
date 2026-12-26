import { useState } from "react";
import { partSources, type PartSource } from "@rig/core";
import { Fold } from "../../components/Fold";
import { useActions } from "../../state";
import { rigVersion } from "../../version";
import { MoreToggle, SettingRow, SettingsGroup } from "./parts";

/** Where Rig.log is, for when Windows won't open the folder. */
export const LOGS_FAILED = "Couldn't open the logs folder. Rig.log is in %LOCALAPPDATA%\\app.rig.desktop\\logs.";

const WIKI = "CC BY-SA 4.0", WIKI_TERMS = "https://creativecommons.org/licenses/by-sa/4.0/";
const Links = ({ list, terms }: { list: readonly PartSource[]; terms?: boolean }) => <>{list.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer">{s.name.replace(/^Wikipedia: /, "")}</a>{terms && ` (${s.licence})`}</span>)}</>;

/** The credits the figures' licences ask for: who made them, under which terms, and that Rig changed them. */
function Sources() {
  const [open, setOpen] = useState(false);
  const all = partSources(), wiki = all.filter((s) => s.licence === WIKI), rest = all.filter((s) => s.licence !== WIKI);
  const facts = rest.filter((s) => /facts/.test(s.licence)), licensed = rest.filter((s) => !/facts/.test(s.licence));
  return (
    <>
      <MoreToggle id="about-sources" title="Where the part figures come from" summary="Wikipedia, open lists of parts and their makers" open={open} onToggle={() => setOpen(!open)} />
      <Fold id="about-sources" open={open}>
        <div className="look-more">
          <SettingRow title="Wikipedia" body={<>Chip sizes, units, clocks, power and dates are adapted from these pages, by their authors, under <a href={WIKI_TERMS} target="_blank" rel="noreferrer">{WIKI}</a>. Rig's lists made from them are under the same terms: <Links list={wiki} />.</>} />
          <SettingRow title="Open lists" body={<>Which part an id is, and what tests Rig's reading of a screen: <Links list={licensed} terms />.</>} />
          <SettingRow title="The makers themselves" body={<>Single figures from their own pages: <Links list={facts} />.</>} />
        </div>
      </Fold>
    </>
  );
}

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
      <Sources />
    </SettingsGroup>
  );
}
