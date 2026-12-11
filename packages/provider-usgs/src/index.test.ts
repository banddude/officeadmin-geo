import { afterEach, describe, expect, it, vi } from "vitest";
import { getElevation, sampleTerrainGrid } from "./index";

describe("provider-usgs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses USGS EPQS elevation responses with provenance", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ value: "142.75", rasterId: 7, resolution: 1 }), { status: 200 }),
    );
    const sample = await getElevation({ latitude: 34.11, longitude: -118.26 });
    expect(sample.elevationM).toBeCloseTo(142.75, 2);
    expect(sample.provenance?.provider).toBe("usgs-epqs");
  });

  it("rejects non-finite elevation values", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ value: "not-a-number" }), { status: 200 }),
    );
    await expect(getElevation({ latitude: 34.11, longitude: -118.26 })).rejects.toThrow("invalid elevation");
  });

  it("samples a clamped terrain grid around a parcel polygon", async () => {
    let n = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      n += 1;
      return new Response(JSON.stringify({ value: 100 + n }), { status: 200 });
    });
    const samples = await sampleTerrainGrid(
      [
        [-118.2601, 34.1100],
        [-118.2599, 34.1100],
        [-118.2599, 34.1102],
        [-118.2601, 34.1102],
      ],
      2,
      10,
    );
    expect(samples).toHaveLength(4);
    expect(samples[0].elevationM).toBeGreaterThan(100);
  });
});
