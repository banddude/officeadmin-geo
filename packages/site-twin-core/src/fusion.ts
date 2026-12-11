// Deterministic Site Twin fusion.
//
// No vision model is involved anywhere in this file. Everything below is
// derived from measured public data (LA County parcel/footprint/height,
// USGS terrain, LARIAC7 land cover, OpenStreetMap streets) plus plain
// neutral defaults that are labeled as defaults, never as observations.
//
// History: the Gemma/Ollama vision extractor was removed Dec 10, 2026 per
// Mike's decision. The old vision-fusion helpers (weighted voting over
// model observations, facade clustering, composition selection) were deleted
// with it. If appearance detail beyond neutral defaults is ever needed
// again, it must come from measured data, not from a vision model.
import { localMeters, nearestFacadeEdgeIndex, polygonCentroid } from "./geometry";
import type {
  BuildingFeature,
  Coordinate,
  FusedValue,
  LineFeature,
  SemanticFacade,
  SemanticMassing,
  SemanticOpening,
  SemanticSiteModel,
  SiteGeometry,
  StreetImageCandidate,
  VisualMassingVolume,
  WallName,
} from "./types";

/** One level per ~3.05 m of measured height. 9.32 m (30.57 ft) -> 3 levels. */
export const METERS_PER_LEVEL = 3.05;

export function levelsFromMeasuredHeight(heightM: number | undefined): number | undefined {
  if (typeof heightM !== "number" || !Number.isFinite(heightM) || heightM < 1.5) return undefined;
  return Math.max(1, Math.min(6, Math.round(heightM / METERS_PER_LEVEL)));
}

function noEvidence(): FusedValue<boolean> {
  return { value: false, confidence: 0, sourceImageIds: [] };
}

function measuredBoolean(value: boolean, confidence: number): FusedValue<boolean> {
  return { value, confidence, sourceImageIds: [] };
}

/**
 * One massing volume per level, from the measured footprint envelope.
 * Level 0 (ground/garage) is set back slightly so the upper levels read as
 * cantilevered over it, the generic hillside-home default. Upper levels use
 * the full measured footprint. Nothing here is per-address: the same rule
 * runs for any building with a measured height.
 */
export function deterministicMassing(levels: number): SemanticMassing {
  const volumes: VisualMassingVolume[] = [];
  for (let level = 0; level < levels; level += 1) {
    volumes.push({
      level,
      widthFraction: 1,
      depthFraction: level === 0 ? 0.82 : 1,
      horizontalCenter: 0.5,
      setback: level === 0 ? "slight" : "none",
      confidence: 0.8,
    });
  }
  return {
    storiesVisible: levels,
    stepped: levels > 1,
    volumes,
    confidence: 0.8,
    sourceImageIds: [],
  };
}

/**
 * Neutral front openings. These are generic defaults, not observations:
 * one small horizontal slit window on the top level, one small square
 * window, one neutral door. No colors are claimed.
 * Door color is deliberately left unset; the renderer uses its neutral
 * default. Never paint it red.
 * When a garage occupies the ground floor front, the square window moves
 * to the level above it so it never overlaps the garage door.
 */
export function deterministicFrontOpenings(
  levels: number,
  heightM: number | undefined,
  hasGarage: boolean,
): { windows: SemanticOpening[]; doors: SemanticOpening[] } {
  const doorHeight = typeof heightM === "number" && heightM > 0
    ? Math.max(0.18, Math.min(0.3, 2.1 / heightM))
    : 0.23;
  return {
    windows: [
      // Upper horizontal slit window (two panes in the real house; the
      // renderer draws a plain slit).
      { x: 0.5, y: (levels - 0.5) / levels, width: 0.28, height: 0.1, confidence: 0.3 },
      // Small square window: ground level left of the entry when the
      // ground floor is not a garage, otherwise one level up.
      hasGarage
        ? { x: 0.22, y: 1.5 / levels, width: 0.12, height: 0.14, confidence: 0.3 }
        : { x: 0.22, y: 0.5 / levels, width: 0.12, height: 0.14, confidence: 0.3 },
    ],
    doors: [
      { x: 0.68, y: 0, width: 0.1, height: doorHeight, confidence: 0.3 },
    ],
  };
}

function emptyFacade(wall: Exclude<WallName, "unknown">): SemanticFacade {
  return {
    wall,
    colors: { value: ["white"], confidence: 0.3, sourceImageIds: [] },
    materials: { value: ["stucco"], confidence: 0.3, sourceImageIds: [] },
    windows: [],
    doors: [],
  };
}

/**
 * Nearest road point to a building centroid. The front of a house faces
 * its street, so when no street imagery exists this is the deterministic
 * stand-in for a camera position when choosing the front facade edge.
 */
function nearestRoadPoint(building: BuildingFeature, roads: LineFeature[]): Coordinate | undefined {
  const centroid = polygonCentroid(building.polygon);
  let best: { point: Coordinate; distance: number } | undefined;
  for (const road of roads) {
    for (const position of road.points) {
      const [x, z] = localMeters(position, centroid);
      const distance = Math.hypot(x, z);
      if (!best || distance < best.distance) {
        best = { point: { latitude: position[1]!, longitude: position[0]! }, distance };
      }
    }
  }
  return best?.point;
}

export function fuseSiteModel(
  address: string,
  geometry: SiteGeometry,
  imagery: StreetImageCandidate[],
): SemanticSiteModel {
  const primaryBuilding = geometry.buildings.find((building) => building.id === geometry.primaryBuildingId) ?? geometry.buildings[0];
  const levels = levelsFromMeasuredHeight(primaryBuilding?.heightM);
  const massing = levels ? deterministicMassing(levels) : undefined;

  const treeSamples = geometry.groundCover.filter((sample) => sample.className === "tree_canopy").length;
  const grassSamples = geometry.groundCover.filter((sample) => sample.className === "grass_shrubs").length;
  const pavedSamples = geometry.groundCover.filter((sample) => sample.className === "other_paved").length;
  const hasGarage = pavedSamples >= 3;
  const openings = levels ? deterministicFrontOpenings(levels, primaryBuilding?.heightM, hasGarage) : { windows: [], doors: [] };

  const warnings: string[] = [
    "Vision extraction removed Dec 10, 2026: appearance is neutral defaults from measured data only, no model observations.",
    "Roof is a neutral flat default; LA County data does not record roof type.",
  ];
  if (levels) {
    warnings.push(
      `Stories derived from measured height (${primaryBuilding?.heightM?.toFixed(2) ?? "?"} m -> ${levels} levels at ${METERS_PER_LEVEL} m/level), not from imagery.`,
    );
  } else {
    warnings.push("No measured building height; massing could not be derived.");
  }
  if (imagery.length === 0) {
    warnings.push("No street imagery was available for facade alignment; the front edge faces the nearest road instead.");
  }

  // Front edge: from the best street image when one exists, otherwise from
  // the nearest road point. If the street query failed too, fall back to
  // the lowest terrain point: on a hillside lot the street sits downhill.
  // Either way the front faces the street, never an arbitrary polygon edge.
  const roadPoint = primaryBuilding ? nearestRoadPoint(primaryBuilding, geometry.roads) : undefined;
  const lowestTerrain = geometry.terrain.length
    ? [...geometry.terrain].sort((a, b) => a.elevationM - b.elevationM)[0]?.coordinate
    : undefined;
  const frontReference = imagery[0] ?? roadPoint ?? lowestTerrain;
  const frontEdgeIndex = primaryBuilding && frontReference
    ? nearestFacadeEdgeIndex(primaryBuilding.polygon, frontReference)
    : undefined;
  const frontSourceId = imagery[0]?.id ?? (roadPoint ? "street:nearest-road" : "terrain:lowest-point");

  const facades: SemanticFacade[] = (["front", "rear", "left", "right"] as const).map((wall) => {
    const facade = emptyFacade(wall);
    if (wall === "front") {
      facade.windows = openings.windows;
      facade.doors = openings.doors;
    }
    return facade;
  });

  return {
    schemaVersion: 1,
    facadeAlignment: frontEdgeIndex != null ? {
      frontEdgeIndex,
      sourceImageId: frontSourceId,
      confidence: imagery[0] ? Math.max(0, Math.min(1, imagery[0].score ?? 0.5)) : roadPoint ? 0.6 : 0.5,
    } : undefined,
    address,
    center: geometry.center,
    generatedAt: new Date().toISOString(),
    geometry,
    storiesApprox: levels ? { value: levels, confidence: 0.8, sourceImageIds: [] } : undefined,
    massing,
    roof: {
      value: { type: "flat" },
      confidence: 0.3,
      sourceImageIds: [],
    },
    facades,
    site: {
      stairs: noEvidence(),
      retainingWalls: noEvidence(),
      driveway: pavedSamples >= 3
        ? measuredBoolean(true, 0.5)
        : noEvidence(),
      grass: grassSamples > 0 ? measuredBoolean(true, Math.min(0.9, grassSamples / 20)) : noEvidence(),
      sidewalk: geometry.sidewalks.length > 0 ? measuredBoolean(true, 0.9) : noEvidence(),
      curb: noEvidence(),
      trees: treeSamples > 0 ? measuredBoolean(true, Math.min(0.9, treeSamples / 20)) : noEvidence(),
      fence: noEvidence(),
      dominantHardscape: undefined,
    },
    imagery,
    warnings,
  };
}
