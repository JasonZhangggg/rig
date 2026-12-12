// How the apps' builds split Rig's screens, for Vite's build.rollupOptions.output.manualChunks.
// The 3D views are fetched only once a page draws one (components/Stage.tsx), so three.js rides in a chunk of its own
// that the first screen never waits on. Only three itself is named: Rollup puts whatever a named chunk imports into
// that chunk too, unless it's named as well, so naming Rig's 3D files would carry the modules they share with the
// first screen (core's startup checks, the appearance settings) into the 3D chunk and back onto the first screen's path.
// three imports nothing outside itself. test/first-load.test.ts builds the app and checks the first screen's files.
const three = /[\\/]node_modules[\\/](?:\.pnpm[\\/]three@[^\\/]+[\\/]node_modules[\\/])?three[\\/]/;

export function manualChunks(id: string): string | undefined {
  return three.test(id) ? "three" : undefined;
}
