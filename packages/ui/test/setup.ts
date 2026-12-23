import { configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

Element.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
// jsdom has no 2D canvas; returning null quietly is what it does anyway.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

// The demo PC does different things by local hour and weekday: a game can be running in the evening, and its month of
// events is laid out from its last Wednesday evening. Tests run as if it's 10 AM on the latest Thursday, with the clock still moving.
// A test that sets its own clock and lets go of it gets this one back afterwards, still moving, so the tests after it
// don't run on the real time of day.
const morning = new Date();
morning.setHours(10, 0, 0, 0);
while (morning.getDay() !== 4) morning.setDate(morning.getDate() - 1);
const shift = morning.getTime() - Date.now();
function pinClock() {
  vi.useRealTimers();
  const now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(now + shift);
}
pinClock();
afterEach(pinClock);

// The demo pretends approval steps take a moment, for the website. Tests don't wait for it.
DemoClient.pace = 0;

// The first screen of a test file waits on the demo PC's data, which takes well over the default second on a busy CI runner.
configure({ asyncUtilTimeout: 10000 });

// A new test opens its page as a visit of its own: what the last one searched for and opened is kept for Back on its step.
let visits = 0;
afterEach(() => { location.hash = `#left-${visits++}`; window.dispatchEvent(new HashChangeEvent("hashchange")); });
