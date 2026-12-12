// The account's screens: Your PCs, sign-in and approving a PC's sign-in from the website.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, RigClient } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { SignIn } = await import("../src/pages/SignIn");
const { DeviceApprove } = await import("../src/pages/DeviceApprove");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

describe("Your PCs", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  // The page is the account's, reached from the PC switcher's menu, but nothing in the sidebar said where you were.
  it("marks the PC switcher, where it's reached from, as the place you are", async () => {
    render(<RigApp client={new DemoClient()} />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    const switcher = within(nav).getByRole("button", { name: /switch PC$/ });
    expect(switcher.getAttribute("aria-current")).toBeNull();
    await open("web");
    expect(await screen.findByRole("heading", { level: 1, name: "Your PCs" })).toBeTruthy();
    expect(switcher.getAttribute("aria-current")).toBe("page");
    expect(within(nav).queryAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(0);
    await open("overview");
    expect(switcher.getAttribute("aria-current")).toBeNull();
  });

  // Health was a bare figure with "health" under it; the rows carried no state you could scan.
  it("shows each PC's health as a ring with its score, grey for a PC that's off", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("navigation", { name: "Main" });
    await open("web");
    const list = within(await screen.findByRole("list", { name: "Your PCs" }));
    const atlas = list.getByRole("img", { name: "Health 96 of 100" });
    expect(atlas.textContent).toBe("96");
    expect(atlas.dataset.level).toBeUndefined();
    const den = list.getByRole("img", { name: "Health 64 of 100" });
    expect(den.closest("li")!.textContent).toMatch(/Last seen 3 days ago/);
    expect(den.dataset.level).toBe("off");
  });
});

describe("sign-in on the website", () => {
  afterEach(() => cleanup());
  const web = () => ({ kind: "web", signInEmail: vi.fn(() => new Promise(() => {})) }) as unknown as RigClient;

  // There was no way to see what was typed, and Create account never asks for the password twice.
  it("shows the password typed, to check it, and hides it again", () => {
    render(<SignIn client={web()} onDone={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Create one" }));
    const field = screen.getByLabelText("Password") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "hunter22" } });
    expect(field.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(field.type).toBe("text");
    expect(field.value).toBe("hunter22");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field.type).toBe("password");
  });

  it("doesn't send the form when Show is pressed", () => {
    const client = web();
    render(<SignIn client={client} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "jo@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter22" } });
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(client.signInEmail).not.toHaveBeenCalled();
  });
});

describe("approving a PC's sign-in on the website", () => {
  afterEach(() => cleanup());
  const jo = { id: "u1", name: "Jo", email: "jo@example.com" } as Account;

  // Approve vanished from under the keyboard when the answer came, leaving focus nowhere and nothing read out.
  it("puts the keyboard on what happened once it's answered", async () => {
    const client = { approveDevice: vi.fn(async () => {}) } as unknown as RigClient;
    render(<DeviceApprove client={client} account={jo} code="ABCD-1234" onClose={() => {}} />);
    const approve = screen.getByRole("button", { name: "Approve" });
    approve.focus();
    fireEvent.click(approve);
    const done = await screen.findByRole("heading", { level: 1, name: "PC signed in" });
    expect(document.activeElement).toBe(done);
  });

  it("does the same when it's declined", async () => {
    const client = { approveDevice: vi.fn(async () => {}) } as unknown as RigClient;
    render(<DeviceApprove client={client} account={jo} code="ABCD-1234" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "That wasn't me" }));
    const done = await screen.findByRole("heading", { level: 1, name: "Sign-in denied" });
    expect(document.activeElement).toBe(done);
  });
});
