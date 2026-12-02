import { describe, expect, it } from "vitest";
import { parseReading } from "../src/boardLayout";

describe("the reader's answer", () => {
  it("takes the JSON out of the answer and drops what isn't a part", () => {
    const r = parseReading(`Here it is: {"form":"atx","board":[1,2,300,380],"items":[["JFP1","fp",1,2,3,4],["bad","fan",1,2],["X","toaster",1,1,2,2]]} done`);
    expect(r).toEqual({ form: "atx", board: [1, 2, 300, 380], items: [["JFP1", "fp", 1, 2, 3, 4], ["X", "other", 1, 1, 2, 2]] });
    expect(parseReading("no layout here")).toBeNull();
  });
});
