/**
 * Words for a wait, like "Loading your games…": grey, with a light passing over them (the shimmer in components.css),
 * and only after a moment, so a quick read never flashes them.
 */
export function Loading({ children }: { children: string }) {
  return <p className="loading" role="status"><span className="shimmer">{children}</span></p>;
}
