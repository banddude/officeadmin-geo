import { afterEach, describe, expect, it, vi } from "vitest";
import { PNG } from "pngjs";
import {
  choosePrimaryBuilding,
  getBuildingsNearPoint,
  getLandCoverSamples,
  getLosAngelesSiteGeometry,
  getParcelAtPoint,
} from "./index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("provider-lacounty", () => {
  it("parses parcel and nearby building features and chooses the primary building", async () => {
    const parcelPayload = {
      type: "FeatureCollection",
      features: [
        {
          id: 901,
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-118.2505, 34.1001],
                [-118.2501, 34.1001],
                [-118.2501, 34.1004],
                [-118.2505, 34.1004],
                [-118.2505, 34.1001],
              ],
            ],
          },
          properties: {
            OBJECTID: 901,
            APN: "5432-001-002",
            SitusAddress: "100 TEST AVE",
          },
        },
      ],
    };

    const buildingPayload = {
      type: "FeatureCollection",
      features: [
        {
          id: 201,
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-118.2504, 34.10015],
                [-118.2502, 34.10015],
                [-118.2502, 34.10035],
                [-118.2504, 34.10035],
                [-118.2504, 34.10015],
              ],
            ],
          },
          properties: {
            OBJECTID: 201,
            HEIGHT: 20,
            ELEV: 400,
            "Shape.STArea()": 1800,
            STATUS: "Unchanged",
          },
        },
        {
          id: 202,
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-118.2512, 34.1008],
                [-118.2510, 34.1008],
                [-118.2510, 34.1010],
                [-118.2512, 34.1010],
                [-118.2512, 34.1008],
              ],
            ],
          },
          properties: {
            OBJECTID: 202,
            HEIGHT: 12,
            ELEV: 390,
            "Shape.STArea()": 900,
          },
        },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/333/query")) {
        return new Response(JSON.stringify(parcelPayload), { status: 200 });
      }
      if (url.includes("/434/query")) {
        return new Response(JSON.stringify(buildingPayload), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const point = { latitude: 34.10025, longitude: -118.2503 };
    const parcel = await getParcelAtPoint(point);
    expect(parcel?.id).toBe("901");
    expect(parcel?.apn).toBe("5432-001-002");
    expect(parcel?.provenance?.provider).toBe("lacounty-parcel");

    const buildings = await getBuildingsNearPoint(point, 45);
    expect(buildings.length).toBe(2);
    expect(buildings[0]?.heightM).toBeCloseTo(20 * 0.3048, 4);
    expect(choosePrimaryBuilding(point, buildings)?.id).toBe("201");

    const site = await getLosAngelesSiteGeometry(point);
    expect(site.primaryBuildingId).toBe("201");
    expect(site.parcel?.id).toBe("901");
    expect(site.provenance.length).toBe(3);
  });

  it("decodes PNG land-cover samples and handles degenerate polygons", async () => {
    const empty = await getLandCoverSamples([[-118.25, 34.1]]);
    expect(empty.samples).toEqual([]);
    expect(empty.provenance.provider).toBe("lacounty-land-cover-2023");

    const png = new PNG({ width: 2, height: 2 });
    // Pixel (0,0): tree_canopy (0,100,0)
    png.data[0] = 0; png.data[1] = 100; png.data[2] = 0; png.data[3] = 255;
    // Pixel (1,0): building (255,0,0)
    png.data[4] = 255; png.data[5] = 0; png.data[6] = 0; png.data[7] = 255;
    // Pixel (0,1): unknown color (1,2,3) -> skipped
    png.data[8] = 1; png.data[9] = 2; png.data[10] = 3; png.data[11] = 255;
    // Pixel (1,1): other_paved (160,160,164)
    png.data[12] = 160; png.data[13] = 160; png.data[14] = 164; png.data[15] = 255;
    const buffer = PNG.sync.write(png);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(buffer), { status: 200 }),
    );

    const result = await getLandCoverSamples(
      [
        [-118.2505, 34.1001],
        [-118.2501, 34.1001],
        [-118.2501, 34.1004],
        [-118.2505, 34.1004],
      ],
      8,
      10,
    );
    expect(result.samples.map((s) => s.className)).toEqual([
      "tree_canopy",
      "building",
      "other_paved",
    ]);
    expect(result.provenance.provider).toBe("lacounty-land-cover-2023");
  });

  it("throws on non-OK HTTP responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("err", { status: 502 }));
    await expect(
      getParcelAtPoint({ latitude: 34.1, longitude: -118.25 }),
    ).rejects.toThrow("502");
  });
});
