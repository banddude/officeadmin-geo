import { describe, expect, it } from "vitest";
import { buildingRepresentation, terrainContactBottomY } from "./rendering";

describe("grounded render selection", () => {
  it("renders measured massing when deterministic volumes exist", () => {
    expect(buildingRepresentation({
      massing: {
        storiesVisible: 3,
        stepped: true,
        volumes: [{ level: 0, widthFraction: 1, horizontalCenter: 0.5, confidence: 0.8 }],
        confidence: 0.8,
        sourceImageIds: [],
      },
    })).toBe("massing");
  });

  it("falls back to the measured shell when no massing exists", () => {
    expect(buildingRepresentation({})).toBe("measured");
    expect(buildingRepresentation({ massing: undefined })).toBe("measured");
  });
});

describe("terrain contact", () => {
  it.each([0, 3, 9.9, 12])("reaches terrain at elevation %s without an exposed-height cap", (terrainY) => {
    const bottom = terrainContactBottomY(10, terrainY);
    expect(bottom).toBeLessThan(terrainY);
    expect(bottom).toBeLessThan(10);
  });
  it("does not leave a tall foundation suspended over downhill terrain", () => {
    expect(terrainContactBottomY(18, 4)).toBeCloseTo(3.95);
  });
});
