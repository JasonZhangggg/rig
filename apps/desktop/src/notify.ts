// Windows notifications for new alerts and finished recordings on this PC. They are sent only while
// Rig's window isn't in front; when it is, the screens already show them.

import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { alertInUnit, alertsToNotify, shownAlerts, type LocalClient, type NotifyLog } from "@rig/core";
import { alertKindsOff, recordingNoticeOn, storedTempUnit } from "@rig/ui";

const LOG = "rig.alerts.notified";

function readLog(): string {
  try { return localStorage.getItem(LOG) ?? "{}"; } catch { return "{}"; }
}

function parse(raw: string): NotifyLog {
  try { const v: unknown = JSON.parse(raw); return v && typeof v === "object" ? (v as NotifyLog) : {}; } catch { return {}; }
}

async function allowed(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === "granted";
}

const focused = () => getCurrentWindow().isFocused().catch(() => document.hasFocus());

/** Watches this PC's alerts and sends a notification for each new one. Returns a stop function. */
export function notifyAlerts(client: LocalClient): () => void {
  let permission: Promise<boolean> | null = null;
  let queue = Promise.resolve();
  return client.watch(client.id, (pc) => {
    queue = queue.then(async () => {
      const before = readLog();
      const { notify, log } = alertsToNotify(shownAlerts(pc.alerts, alertKindsOff()), parse(before), Date.now());
      const after = JSON.stringify(log);
      if (after !== before) { try { localStorage.setItem(LOG, after); } catch { /* storage unavailable */ } }
      if (!notify.length || (await focused())) return;
      if (!(await (permission ??= allowed().catch(() => false)))) return;
      const unit = storedTempUnit();
      for (const a of notify.map((x) => alertInUnit(x, unit))) sendNotification({ title: a.title, body: a.detail });
    }).catch(() => {});
  });
}

/** The notification for a finished recording, when it's left on in Settings and Rig's window isn't in front. */
export function notifyRecording(n: { title: string; body: string }) {
  if (!recordingNoticeOn()) return;
  void (async () => {
    if (await focused()) return;
    if (await allowed()) sendNotification(n);
  })().catch(() => {});
}

/** The notification for something Rig watches for (a crash again, a check back that's due), while Rig's window isn't in front. Pressing it brings Rig forward, where the chat opens on it. */
export function notifyWatch(n: { title: string; body: string }) {
  void (async () => {
    if (await focused()) return;
    if (await allowed()) sendNotification(n);
  })().catch(() => {});
}

/**
 * Rig needs the person, or a long answer is ready, while its window isn't in front (the app it works in may cover it).
 * Something that waits on them also flashes the taskbar button until they come back.
 */
export function tell(n: { title: string; body: string; waits?: boolean }) {
  void (async () => {
    if (await focused()) return;
    if (n.waits) void getCurrentWindow().requestUserAttention(UserAttentionType.Critical).catch(() => {});
    if (await allowed()) sendNotification({ title: n.title, body: n.body });
  })().catch(() => {});
}
