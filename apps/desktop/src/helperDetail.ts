/** The line under "Rig couldn't start its helper": what went wrong and what to do, without repeating the headline or saying Reinstall twice. */
export function helperDetail(e: unknown): string {
  const problem = String(e).replace(/^Error:\s*/, "").replace(/^Rig couldn't start its helper\.\s*/, "");
  return /reinstall rig/i.test(problem) ? problem : `${problem} Try again, and if it keeps happening, reinstall Rig.`.trim();
}
