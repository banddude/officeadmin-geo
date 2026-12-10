import { describe, expect, it } from "vitest";
import type { MapRoute, MapSite, MapTechnician } from "@officeadmin-geo/geo-types";
import {
  DEFAULT_LAYER_VISIBILITY,
  DEFAULT_STALE_AFTER_MS,
  MAPBOX_LAYER_IDS,
  getMapboxLayerVisibilities,
  isTechnicianLocationStale,
  resolveLayerVisibility,
  routesToGeoJSON,
  sitesToGeoJSON,
  techniciansToGeoJSON,
} from "./geojson";

const BASE_NOW_MS = Date.parse("2026-12-09T17:00:00.000Z");

describe("isTechnicianLocationStale", () => {
  it("marks missing or invalid timestamps as stale", () => {
    expect(isTechnicianLocationStale(undefined, BASE_NOW_MS)).toBe(true);
    expect(isTechnicianLocationStale("", BASE_NOW_MS)).toBe(true);
    expect(isTechnicianLocationStale("not-a-timestamp", BASE_NOW_MS)).toBe(true);
  });

  it("treats timestamps within or equal to the freshness window as fresh", () => {
    const freshTimestamp = new Date(BASE_NOW_MS - 5 * 60 * 1000).toISOString();
    const boundaryTimestamp = new Date(BASE_NOW_MS - DEFAULT_STALE_AFTER_MS).toISOString();

    expect(isTechnicianLocationStale(freshTimestamp, BASE_NOW_MS)).toBe(false);
    expect(isTechnicianLocationStale(boundaryTimestamp, BASE_NOW_MS)).toBe(false);
  });

  it("marks timestamps older than the freshness window as stale", () => {
    const staleTimestamp = new Date(BASE_NOW_MS - DEFAULT_STALE_AFTER_MS - 1).toISOString();
    expect(isTechnicianLocationStale(staleTimestamp, BASE_NOW_MS)).toBe(true);
  });

  it("honors a custom staleAfterMs threshold", () => {
    const customWindowMs = 5 * 60 * 1000;
    const sixMinutesAgo = new Date(BASE_NOW_MS - 6 * 60 * 1000).toISOString();
    const fourMinutesAgo = new Date(BASE_NOW_MS - 4 * 60 * 1000).toISOString();

    expect(isTechnicianLocationStale(sixMinutesAgo, BASE_NOW_MS, customWindowMs)).toBe(true);
    expect(isTechnicianLocationStale(fourMinutesAgo, BASE_NOW_MS, customWindowMs)).toBe(false);
  });
});

describe("sitesToGeoJSON", () => {
  it("converts sites into Point features with default status and category", () => {
    const sites: MapSite[] = [
      {
        id: "site-1",
        name: "Silver Lake TI",
        latitude: 34.0861,
        longitude: -118.2702,
        status: "active",
        category: "commercial",
      },
      {
        id: "site-2",
        name: "DTLA Service",
        latitude: 34.0478,
        longitude: -118.2519,
      },
    ];

    const collection = sitesToGeoJSON(sites);

    expect(collection.type).toBe("FeatureCollection");
    expect(collection.features).toHaveLength(2);
    expect(collection.features[0]).toEqual({
      type: "Feature",
      id: "site-1",
      geometry: {
        type: "Point",
        coordinates: [-118.2702, 34.0861],
      },
      properties: {
        id: "site-1",
        name: "Silver Lake TI",
        status: "active",
        category: "commercial",
      },
    });
    expect(collection.features[1]?.properties).toEqual({
      id: "site-2",
      name: "DTLA Service",
      status: "unknown",
      category: "",
    });
  });

  it("handles 10,000 sites deterministically for clustering input", () => {
    const siteCount = 10_000;
    const sites: MapSite[] = Array.from({ length: siteCount }, (_, index) => ({
      id: `site-${index}`,
      name: `Job ${index}`,
      latitude: 34.0 + (index % 100) * 0.001,
      longitude: -118.4 + Math.floor(index / 100) * 0.001,
      status: index % 2 === 0 ? "active" : "scheduled",
    }));

    const startedAt = performance.now();
    const collection = sitesToGeoJSON(sites);
    const elapsedMs = performance.now() - startedAt;

    expect(collection.features).toHaveLength(siteCount);
    expect(collection.features[0]?.id).toBe("site-0");
    expect(collection.features[siteCount - 1]?.id).toBe("site-9999");
    expect(elapsedMs).toBeLessThan(500);
  });
});

describe("techniciansToGeoJSON", () => {
  it("computes deterministic stale flags and defaults heading/status", () => {
    const technicians: MapTechnician[] = [
      {
        id: "tech-fresh",
        name: "Tech 1",
        latitude: 34.0754,
        longitude: -118.2606,
        heading: 118,
        status: "working",
        lastUpdatedAt: new Date(BASE_NOW_MS - 2 * 60 * 1000).toISOString(),
      },
      {
        id: "tech-stale",
        name: "Tech 2",
        latitude: 34.1397,
        longitude: -118.2444,
        lastUpdatedAt: new Date(BASE_NOW_MS - 47 * 60 * 1000).toISOString(),
      },
    ];

    const collection = techniciansToGeoJSON(technicians, { nowMs: BASE_NOW_MS });

    expect(collection.features).toHaveLength(2);
    expect(collection.features[0]?.properties).toEqual({
      id: "tech-fresh",
      name: "Tech 1",
      heading: 118,
      stale: false,
      status: "working",
    });
    expect(collection.features[1]?.properties).toEqual({
      id: "tech-stale",
      name: "Tech 2",
      heading: 0,
      stale: true,
      status: "unknown",
    });
  });
});

describe("routesToGeoJSON", () => {
  it("filters out routes with fewer than two points and converts valid routes to LineStrings", () => {
    const routes: MapRoute[] = [
      {
        id: "route-too-short",
        technicianId: "tech-1",
        points: [{ latitude: 34.0754, longitude: -118.2606 }],
      },
      {
        id: "route-valid",
        technicianId: "tech-1",
        points: [
          { latitude: 34.0754, longitude: -118.2606 },
          { latitude: 34.0861, longitude: -118.2702 },
        ],
      },
      {
        id: "route-unassigned",
        points: [
          { latitude: 34.0478, longitude: -118.2519 },
          { latitude: 34.0522, longitude: -118.2437 },
        ],
      },
    ];

    const collection = routesToGeoJSON(routes);

    expect(collection.features).toHaveLength(2);
    expect(collection.features[0]).toEqual({
      type: "Feature",
      id: "route-valid",
      geometry: {
        type: "LineString",
        coordinates: [
          [-118.2606, 34.0754],
          [-118.2702, 34.0861],
        ],
      },
      properties: {
        id: "route-valid",
        technicianId: "tech-1",
      },
    });
    expect(collection.features[1]?.properties).toEqual({
      id: "route-unassigned",
      technicianId: "",
    });
  });
});

describe("layer visibility resolution", () => {
  it("defaults all layers to visible", () => {
    expect(resolveLayerVisibility()).toEqual(DEFAULT_LAYER_VISIBILITY);
    const visibilities = getMapboxLayerVisibilities();
    for (const layerId of Object.values(MAPBOX_LAYER_IDS)) {
      expect(visibilities[layerId]).toBe("visible");
    }
  });

  it("hides site labels when either sites or labels are disabled", () => {
    const noLabels = getMapboxLayerVisibilities({ labels: false });
    expect(noLabels[MAPBOX_LAYER_IDS.SITES]).toBe("visible");
    expect(noLabels[MAPBOX_LAYER_IDS.SITE_CLUSTERS]).toBe("visible");
    expect(noLabels[MAPBOX_LAYER_IDS.SITE_LABELS]).toBe("none");
    expect(noLabels[MAPBOX_LAYER_IDS.TECHNICIAN_LABELS]).toBe("none");

    const noSites = getMapboxLayerVisibilities({ sites: false, labels: true });
    expect(noSites[MAPBOX_LAYER_IDS.SITE_CLUSTERS]).toBe("none");
    expect(noSites[MAPBOX_LAYER_IDS.SITE_CLUSTER_COUNT]).toBe("none");
    expect(noSites[MAPBOX_LAYER_IDS.SITES]).toBe("none");
    expect(noSites[MAPBOX_LAYER_IDS.SITE_LABELS]).toBe("none");
    expect(noSites[MAPBOX_LAYER_IDS.TECHNICIANS]).toBe("visible");
    expect(noSites[MAPBOX_LAYER_IDS.TECHNICIAN_LABELS]).toBe("visible");
  });

  it("toggles technicians and routes independently", () => {
    const result = getMapboxLayerVisibilities({
      technicians: false,
      routes: false,
    });

    expect(result[MAPBOX_LAYER_IDS.TECHNICIANS]).toBe("none");
    expect(result[MAPBOX_LAYER_IDS.TECHNICIAN_HEADING]).toBe("none");
    expect(result[MAPBOX_LAYER_IDS.TECHNICIAN_LABELS]).toBe("none");
    expect(result[MAPBOX_LAYER_IDS.ROUTES]).toBe("none");
    expect(result[MAPBOX_LAYER_IDS.SITES]).toBe("visible");
  });
});
