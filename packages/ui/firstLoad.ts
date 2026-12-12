// What an app's first screen loads, from a real production build: the entry chunk and every chunk it imports
// statically (the browser fetches those before the app starts), as the source modules in them. The apps' tests use it
// to keep the 3D views and Anthropic's SDK off the first screen (chunks.ts, components/Stage.tsx, ai/src/sdk.ts).
import { build, type Rollup } from "vite";

export async function firstLoadModules(configFile: string, entry: RegExp): Promise<string[]> {
  const out = await build({ configFile, logLevel: "silent", build: { write: false, minify: false, reportCompressedSize: false } });
  const chunks = new Map<string, Rollup.OutputChunk>();
  for (const o of ([] as Rollup.RollupOutput[]).concat(out as Rollup.RollupOutput)) {
    for (const f of o.output) if (f.type === "chunk") chunks.set(f.fileName, f);
  }
  const start = [...chunks.values()].find((c) => c.isEntry && entry.test(c.facadeModuleId ?? ""));
  if (!start) throw new Error(`No entry chunk for ${entry}`);
  const seen = new Set<string>(), todo = [start.fileName];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...(chunks.get(f)?.imports ?? []));
  }
  return [...seen].flatMap((f) => Object.keys(chunks.get(f)?.modules ?? {}));
}
