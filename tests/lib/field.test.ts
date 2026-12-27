import { describe, expect, it } from "vitest";
import { catchYardLine } from "@/lib/field";

describe("catchYardLine", () => {
  it("steps back from the end of the play toward the offense's own goal", () => {
    // Home attacks toward 100: a catch ending at 40 with 6 YAC was made at 34.
    expect(catchYardLine(40, 6, true)).toBe(34);
    // Away attacks toward 0: ending at 40 with 6 YAC means caught at 46.
    expect(catchYardLine(40, 6, false)).toBe(46);
  });

  it("stays on the field", () => {
    expect(catchYardLine(2, 5, true)).toBe(0);
    expect(catchYardLine(98, 5, false)).toBe(100);
  });
});
