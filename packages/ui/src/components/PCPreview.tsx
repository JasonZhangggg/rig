import { useEffect, useRef } from "react";
import type { PC } from "@rig/core";
import type { PCScene, SceneTheme } from "../scene";
import { sceneTheme } from "../themes";
import { afterPaint, sceneIn } from "./sceneIn";
import "../styles/scene-labels.css";

/**
 * A standalone, slowly turning 3D PC, for the website. Its code comes after the page has painted, and the PC fades in
 * once drawn. Falls back to nothing without WebGL.
 */
export function PCPreview({ pc, className, theme = sceneTheme }: { pc: PC; className?: string; theme?: SceneTheme }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let scene: PCScene | null = null, gone = false;
    afterPaint(() => void import("../scene").then(({ createScene }) => {
      if (gone || !ref.current) return;
      try {
        scene = createScene(ref.current);
        scene.setPC(pc, theme);
        scene.setZoomable(false);
        scene.setSpin(true);
        sceneIn(ref.current);
      } catch { /* no WebGL: the page reads fine without the picture */ }
    }).catch(() => { /* the code didn't arrive: the same */ }));
    return () => { gone = true; scene?.dispose(); };
  }, [pc, theme]);
  return <div ref={ref} className={className} aria-hidden="true" />;
}
