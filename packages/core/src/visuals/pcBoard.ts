import { layoutFromReading, type BoardLayout } from "../boardLayout";
import { resolveBuild, withDriveSlots, type BoardShape } from "../build";
import type { PC } from "../model";

/** Asks for what Rig read of a board model's layout from its manual, when it has. */
export type ReadLayout = (maker: string, model: string) => Promise<BoardLayout | null>;

/** The PC's board: Rig's record of the model, else the layout read from its manual, else a typical one. Null on a laptop. */
export async function pcBoard(view: PC, readLayout?: ReadLayout): Promise<BoardShape | null> {
  const mb = view.parts?.motherboard;
  if (!mb || view.kind === "laptop") return null;
  const of = (boardLayout?: Omit<BoardShape, "source">) => resolveBuild({ board: { manufacturer: mb.maker ?? "", product: mb.model ?? "" }, memory: { slotsTotal: view.board?.memorySlots, modules: [] }, ...(boardLayout ? { boardLayout } : {}) }).board;
  const own = of();
  const read = own.source !== "detected" && mb.maker && mb.model ? await readLayout?.(mb.maker, mb.model).catch(() => null) : null;
  return withDriveSlots(read ? of(layoutFromReading(read)) : own, view.board?.drives ?? []);
}
