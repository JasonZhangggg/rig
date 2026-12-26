import { defineConfig } from "vitest/config";
// The test files share a worker's modules instead of loading all of Rig's core again for each one, which took longer
// than the tests. A test that changes something every file sees (the clock, a global) puts it back.
export default defineConfig({ test: { environment: "node", isolate: false } });
