import { beforeEach, expect, it, vi } from "vitest";

const window = { front: true, flash: vi.fn(async () => {}) };
const sendNotification = vi.fn();
vi.mock("@tauri-apps/api/window", () => ({ UserAttentionType: { Critical: 1, Informational: 2 }, getCurrentWindow: () => ({ isFocused: async () => window.front, requestUserAttention: window.flash }) }));
vi.mock("@tauri-apps/plugin-notification", () => ({ isPermissionGranted: async () => true, requestPermission: async () => "granted", sendNotification }));
const { tell } = await import("../src/notify");
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { window.flash.mockClear(); sendNotification.mockClear(); });

it("says nothing while Rig is in front, where the question is on screen", async () => {
  window.front = true;
  tell({ title: "Rig needs your answer", body: "Let Rig look at Settings?", waits: true });
  await settle();
  expect(sendNotification).not.toHaveBeenCalled();
  expect(window.flash).not.toHaveBeenCalled();
});

it("behind another window, notifies and flashes the taskbar for a question, and only notifies for an answer", async () => {
  window.front = false;
  tell({ title: "Rig needs your answer", body: "Let Rig look at Settings?", waits: true });
  await settle();
  expect(sendNotification).toHaveBeenCalledWith({ title: "Rig needs your answer", body: "Let Rig look at Settings?" });
  expect(window.flash).toHaveBeenCalledOnce();
  tell({ title: "Rig answered", body: "It's in Ask." });
  await settle();
  expect(sendNotification).toHaveBeenCalledTimes(2);
  expect(window.flash).toHaveBeenCalledOnce();
});
