import { describe, expect, it } from "vitest";
import { deterministicFrontOpenings, deterministicMassing, fuseSiteModel, levelsFromMeasuredHeight } from "./fusion";
import type { SiteGeometry, StreetImageCandidate } from "./types";

const geometry: SiteGeometry = {
  center: { latitude: 34.09962, longitude: -118.25278 },
  buildings: [{
    id: "building",
    polygon: [[-118.2528, 34.0996], [-118.2527, 34.0996], [-118.2527, 34.0997], [-118.2528, 34.0997], [-118.2528, 34.0996]],
    heightM: 9.32,
    provenance: { provider: "test" },
  }],
  primaryBuildingId: "building",
  roads: [{ id: "road", points: [[-118.2528, 34.0995], [-118.2527, 34.0995]], provenance: { provider: "test" } }],
  sidewalks: [{ id: "walk", points: [[-118.2528, 34.0996], [-118.2527, 34.0996]], provenance: { provider: "test" } }],
  terrain: [
    { coordinate: { latitude: 34.0995, longitude: -118.2528 }, elevationM: 100, provenance: { provider: "test" } },
    { coordinate: { latitude: 34.0997, longitude: -118.2527 }, elevationM: 110, provenance: { provider: "test" } },
  ],
  groundCover: [
    { coordinate: { latitude: 34.0996, longitude: -118.2528 }, className: "tree_canopy" },
    { coordinate: { latitude: 34.0996, longitude: -118.2527 }, className: "grass_shrubs" },
    { coordinate: { latitude: 34.0996, longitude: -118.2527 }, className: "other_paved" },
    { coordinate: { latitude: 34.0996, longitude: -118.2527 }, className: "other_paved" },
    { coordinate: { latitude: 34.0996, longitude: -118.2527 }, className: "other_paved" },
  ],
  provenance: [],
};

const imagery: StreetImageCandidate[] = [
  { id: "a", provider: "test", latitude: 34.099, longitude: -118.252, imageUrl: "a", score: 0.9 },
];

describe("deterministic fusion", () => {
  it("derives three levels from the measured 30.57 ft height", () => {
    expect(levelsFromMeasuredHeight(9.32)).toBe(3);
    expect(levelsFromMeasuredHeight(undefined)).toBeUndefined();
    expect(levelsFromMeasuredHeight(3.1)).toBe(1);
  });

  it("builds one massing volume per level with a set-back ground level", () => {
    const massing = deterministicMassing(3);
    expect(massing.volumes).toHaveLength(3);
    expect(massing.volumes[0]?.setback).toBe("slight");
    expect(massing.volumes[0]?.depthFraction).toBeLessThan(1);
    expect(massing.volumes[1]?.setback).toBe("none");
    expect(massing.storiesVisible).toBe(3);
  });

  it("uses neutral default openings, with no color claims", () => {
    const { windows, doors } = deterministicFrontOpenings(3, 9.32, false);
    expect(windows).toHaveLength(2);
    expect(doors).toHaveLength(1);
    expect(windows.every((window) => window.color === undefined)).toBe(true);
    expect(doors[0]?.color).toBeUndefined();
  });

  it("moves the square window off the garage door when a garage is present", () => {
    const { windows } = deterministicFrontOpenings(3, 9.32, true);
    // Garage door spans normalized x 0.05-0.47 at ground level; the square
    // window must not sit on it.
    const square = windows.find((window) => window.width === 0.12);
    expect(square).toBeDefined();
    expect(square!.y).toBeGreaterThan(1 / 3);
  });

  it("fuses stories, massing, roof default, and site facts from measured data only", () => {
    const model = fuseSiteModel("2629 Corralitas Dr, Los Angeles, CA 90039", geometry, imagery);
    expect(model.storiesApprox?.value).toBe(3);
    expect(model.massing?.volumes).toHaveLength(3);
    expect(model.roof.value.type).toBe("flat");
    expect(model.roof.confidence).toBeLessThan(0.5);
    expect(model.site.sidewalk.value).toBe(true);
    expect(model.site.trees.value).toBe(true);
    expect(model.site.grass.value).toBe(true);
    expect(model.site.driveway.value).toBe(true);
    expect(model.site.stairs.value).toBe(false);
    expect(model.facades.find((facade) => facade.wall === "front")?.windows).toHaveLength(2);
    expect(model.facades.find((facade) => facade.wall === "front")?.doors).toHaveLength(1);
    expect(model.warnings.join(" ")).toContain("Vision extraction removed");
  });

  it("derives the front edge from the nearest road when no imagery exists", () => {
    const model = fuseSiteModel("2629 Corralitas Dr, Los Angeles, CA 90039", geometry, []);
    expect(model.facadeAlignment?.sourceImageId).toBe("street:nearest-road");
    expect(typeof model.facadeAlignment?.frontEdgeIndex).toBe("number");
    expect(model.warnings.join(" ")).toContain("front edge faces the nearest road");
  });

  it("falls back to the lowest terrain point when the street query fails too", () => {
    const noRoads: SiteGeometry = { ...geometry, roads: [], sidewalks: [] };
    const model = fuseSiteModel("2629 Corralitas Dr, Los Angeles, CA 90039", noRoads, []);
    expect(model.facadeAlignment?.sourceImageId).toBe("terrain:lowest-point");
    expect(typeof model.facadeAlignment?.frontEdgeIndex).toBe("number");
  });

  it("falls back to the measured shell with no massing when height is missing", () => {
    const noHeight: SiteGeometry = {
      ...geometry,
      buildings: [{ ...geometry.buildings[0]!, heightM: undefined }],
    };
    const model = fuseSiteModel("test", noHeight, []);
    expect(model.storiesApprox).toBeUndefined();
    expect(model.massing).toBeUndefined();
    expect(model.warnings.join(" ")).toContain("No measured building height");
  });
});
