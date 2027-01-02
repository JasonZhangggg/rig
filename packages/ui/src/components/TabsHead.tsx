// A page's title with its tabs under it, each its own address, so a link opens the right one.
import type { ReactNode } from "react";
import type { Route } from "@rig/core";

export function TabsHead({ title, tabs, at, end }: { title: string; tabs: readonly [Route, string][]; at: Route; /** A button at the tabs' right end. */ end?: ReactNode }) {
  return (
    <div className="page-head pc-head has-tabs">
      <div><h1>{title}</h1></div>
      <nav className="lg-views pc-views" aria-label={title}>{tabs.map(([r, label]) => <a key={r} href={`#${r}`} aria-current={at === r ? "page" : undefined}>{label}</a>)}</nav>
      {end && <div className="pc-customize">{end}</div>}
    </div>
  );
}
