// rules/apps.json: the common apps Rig knows for computer use, how the helper opens each (screen.open), and what Rig
// does there. The helper reads the same file (helper/RigHelper/ScreenSee.cs); this is its typed view for the app and
// the AI, which name an app only by an id or name here.

import appsJson from "./rules/apps.json";

/** One way to open an app: an ms-settings: page, a console in System32, a Control Panel page, a program, or a Store app. */
export type AppLaunch = { uri: string } | { msc: string } | { control: string } | { exe: string } | { aumid: string };

/** act: Rig looks and acts (through the permission rules). look: Rig looks; acting stays refused. person: Rig opens it for the person only. */
export type AppUse = "act" | "look" | "person";

export interface KnownPage {
  id: string;
  name: string;
  open: AppLaunch | AppLaunch[];
  titles?: string[];
}

export interface KnownApp {
  id: string;
  name: string;
  open: AppLaunch | AppLaunch[];
  image?: string;
  families?: string[];
  signers?: string[];
  titles?: string[];
  use: AppUse;
  landmarks?: { what: string; automationId: string }[];
  pages?: KnownPage[];
  /** The direct Rig step that does the job, to try first. */
  instead?: string;
  /** Parts nobody has checked on a real PC yet. */
  unverified: string[];
}

export const KNOWN_APPS = (appsJson as unknown as { apps: KnownApp[] }).apps;

const fold = (s: string) => s.trim().toLowerCase();

/** The app and page a name means, as screen.open takes it: an id or name, or a page as `<id>/<page id>` or `<name> > <page name>`. */
export function knownApp(asked: string): { app: KnownApp; page?: KnownPage } | null {
  const a = fold(asked);
  for (const app of KNOWN_APPS) {
    if (fold(app.id) === a || fold(app.name) === a) return { app };
    for (const page of app.pages ?? []) if (`${fold(app.id)}/${fold(page.id)}` === a || `${fold(app.name)} > ${fold(page.name)}` === a) return { app, page };
  }
  return null;
}

/** Every name screen.open takes, entries then their pages, for the AI's tool description. */
export const KNOWN_APP_NAMES = KNOWN_APPS.flatMap((a) => [a.name, ...(a.pages ?? []).map((p) => `${a.name} > ${p.name}`)]);

const fits = (a: KnownApp, image: string, signer: string | null, family: string | undefined) => {
  const file = fold(image.slice(image.lastIndexOf("\\") + 1));
  if (a.image && a.image !== file) return false;
  if (family && a.families?.includes(fold(family))) return true;
  return !!a.image && signer !== null && !!a.signers?.includes(signer);
};

/** Rig's name for a window's program, as the helper names it (ScreenSee.cs KnownApps.Name): the tools that share one program by their window's title. */
export function knownAppName(image: string, signer: string | null, family?: string, title = ""): string | null {
  const t = fold(title);
  const titled = (a: KnownApp) => !!a.titles?.length || !!a.pages?.some((p) => p.titles?.length);
  for (const a of [...KNOWN_APPS.filter(titled), ...KNOWN_APPS.filter((a) => !titled(a))]) {
    if (!fits(a, image, signer, family)) continue;
    const page = a.pages?.find((p) => p.titles?.some((x) => fold(x) === t));
    if (page) return `${a.name} > ${page.name}`;
    if (!a.titles?.length || a.titles.some((x) => fold(x) === t)) return a.name;
  }
  return null;
}
