import { afterEach, describe, expect, it, vi } from "vitest";
import { geocodeAddress, getNearbyStreetContext } from "./index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("provider-openstreetmap", () => {
  it("geocodes an address via Nominatim", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            place_id: 4242,
            lat: "34.10025",
            lon: "-118.25030",
            display_name: "100 Test Ave, Los Angeles, CA",
          },
        ]),
        { status: 200 },
      ),
    );

    const result = await geocodeAddress("100 Test Ave, Los Angeles, CA");
    expect(result.latitude).toBeCloseTo(34.10025, 5);
    expect(result.longitude).toBeCloseTo(-118.2503, 5);
    expect(result.provider).toBe("nominatim");
    expect(result.providerId).toBe("4242");
  });

  it("throws when Nominatim returns no results or HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([]), { status: 200 }),
    );
    await expect(geocodeAddress("Nowhere")).rejects.toThrow("No geocoding result");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("rate limited", { status: 429 }),
    );
    await expect(geocodeAddress("Anywhere")).rejects.toThrow("429");
  });

  it("splits Overpass highway ways into roads and sidewalks", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          elements: [
            { type: "node", id: 1 },
            {
              type: "way",
              id: 10,
              tags: { highway: "residential", name: "Test St", width: "9.5" },
              geometry: [
                { lat: 34.1001, lon: -118.2505 },
                { lat: 34.1003, lon: -118.2501 },
              ],
            },
            {
              type: "way",
              id: 11,
              tags: { highway: "footway" },
              geometry: [
                { lat: 34.10015, lon: -118.2505 },
                { lat: 34.10035, lon: -118.2501 },
              ],
            },
            {
              type: "way",
              id: 12,
              tags: { highway: "residential" },
              geometry: [{ lat: 34.1, lon: -118.25 }],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const context = await getNearbyStreetContext({ latitude: 34.1002, longitude: -118.2503 }, 100);
    expect(context.roads.length).toBe(1);
    expect(context.roads[0]?.id).toBe("osm-way-10");
    expect(context.roads[0]?.widthM).toBe(9.5);
    expect(context.sidewalks.length).toBe(1);
    expect(context.sidewalks[0]?.id).toBe("osm-way-11");
  });
});
