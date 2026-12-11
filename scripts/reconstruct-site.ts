// Deterministic Site Twin reconstruction.
//
// No vision model runs anywhere in this script. The pipeline is:
//   address -> geocode -> LA County parcel/footprint/measured height,
//   USGS terrain, LARIAC7 land cover, OSM streets -> street-imagery
//   discovery (positions only, for facade alignment and camera framing)
//   -> deterministic fusion -> site-twin.json
//
// History: the Gemma/Ollama vision extractor was removed Dec 10, 2026 per
// Mike's decision. Appearance is neutral defaults from measured data only.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { extentPolygon, fuseSiteModel, polygonCentroid, rankStreetImages, selectDistinctStreetImages, type Coordinate, type StreetImageCandidate } from "../packages/site-twin-core/src/index.ts";
import { getLandCoverSamples, getLosAngelesSiteGeometry } from "../packages/provider-lacounty/src/index.ts";
import { findKartaViewImages } from "../packages/provider-kartaview/src/index.ts";
import { findMapillaryImages } from "../packages/provider-mapillary/src/index.ts";
import { findGoogleStreetViewImages } from "../packages/provider-google-streetview-research/src/index.ts";
import { geocodeAddress, getNearbyStreetContext } from "../packages/provider-openstreetmap/src/index.ts";
import { getElevation, sampleTerrainGrid } from "../packages/provider-usgs/src/index.ts";

interface CliOptions {
  address: string;
  latitude?: number;
  longitude?: number;
  output: string;
  analysisOutput?: string;
  radiusM: number;
  imageLimit: number;
  imageryProviders: string[];
}

function argsToOptions(argv: string[]): CliOptions {
  const read = (name: string) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const address = read("--address") ?? "2629 Corralitas Dr, Los Angeles, CA 90039";
  const latitude = read("--latitude");
  const longitude = read("--longitude");
  const output = read("--output") ?? "apps/site-twin-demo/public/site-twin.json";
  const radius = Number(read("--radius") ?? 500);
  const imageLimit = Number(read("--images") ?? 4);
  return {
    address,
    latitude: latitude == null ? undefined : Number(latitude),
    longitude: longitude == null ? undefined : Number(longitude),
    output,
    analysisOutput: read("--analysis-output") ?? `${output.replace(/\.json$/i, "")}.analysis.json`,
    radiusM: Number.isFinite(radius) ? radius : 500,
    imageLimit: Number.isFinite(imageLimit) ? imageLimit : 4,
    imageryProviders: (read("--imagery") ?? (process.env.MAPILLARY_ACCESS_TOKEN ? "google,mapillary,kartaview" : "google,kartaview")).split(",").map((value) => value.trim().toLowerCase()).filter(Boolean),
  };
}

async function targetCoordinate(options: CliOptions): Promise<Coordinate> {
  if (typeof options.latitude === "number" && Number.isFinite(options.latitude) && typeof options.longitude === "number" && Number.isFinite(options.longitude)) {
    return { latitude: options.latitude, longitude: options.longitude };
  }
  const geocode = await geocodeAddress(options.address);
  console.log(`Geocoded: ${geocode.latitude.toFixed(6)}, ${geocode.longitude.toFixed(6)} via ${geocode.provider}`);
  return { latitude: geocode.latitude, longitude: geocode.longitude };
}

async function main() {
  const options = argsToOptions(process.argv.slice(2));
  const point = await targetCoordinate(options);
  console.log(`Target: ${options.address}`);

  const countyGeometry = await getLosAngelesSiteGeometry(point);
  const contextPolygon = extentPolygon([
    ...(countyGeometry.parcel ? [countyGeometry.parcel.polygon] : []),
    ...countyGeometry.buildings.map((building) => building.polygon),
  ]);
  const terrainPolygon = contextPolygon.length ? contextPolygon : countyGeometry.parcel?.polygon ?? countyGeometry.buildings[0]?.polygon ?? [];
  const [streetContext, terrain, landCover, buildingGroundElevations] = await Promise.all([
    getNearbyStreetContext(point).catch((error) => {
      console.warn(`Street context unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return { roads: [], sidewalks: [] };
    }),
    sampleTerrainGrid(terrainPolygon, 9, 18).catch((error) => {
      console.warn(`Terrain unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }),
    getLandCoverSamples(terrainPolygon, 64, 12).catch((error) => {
      console.warn(`Land cover unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return { samples: [], provenance: undefined };
    }),
    Promise.all(countyGeometry.buildings.map(async (building) => {
      const center = polygonCentroid(building.polygon);
      try {
        const sample = await getElevation(center);
        return [building.id, sample.elevationM] as const;
      } catch {
        return [building.id, undefined] as const;
      }
    })),
  ]);

  const terrainProvenance = terrain.find((sample) => sample.provenance)?.provenance;
  const geometry = {
    ...countyGeometry,
    buildings: countyGeometry.buildings.map((building) => ({
      ...building,
      groundElevationM: buildingGroundElevations.find(([id]) => id === building.id)?.[1],
    })),
    roads: streetContext.roads,
    sidewalks: streetContext.sidewalks,
    terrain,
    groundCover: landCover.samples,
    provenance: [
      ...countyGeometry.provenance,
      ...streetContext.roads.flatMap((road) => road.provenance ? [road.provenance] : []),
      ...streetContext.sidewalks.flatMap((sidewalk) => sidewalk.provenance ? [sidewalk.provenance] : []),
      ...(terrainProvenance ? [terrainProvenance] : []),
      ...(landCover.provenance ? [landCover.provenance] : []),
    ],
  };

  const primary = geometry.buildings.find((building) => building.id === geometry.primaryBuildingId) ?? geometry.buildings[0];
  console.log(`Parcel: ${geometry.parcel?.id ?? "not found"}`);
  console.log(`Buildings: ${geometry.buildings.length}`);
  console.log(`Primary building: ${primary?.id ?? "not found"}${primary?.heightM ? `, ${primary.heightM.toFixed(2)} m measured height` : ""}`);
  if (geometry.terrain.length) {
    const elevations = geometry.terrain.map((sample) => sample.elevationM);
    console.log(`Terrain: ${geometry.terrain.length} samples, ${(Math.max(...elevations) - Math.min(...elevations)).toFixed(2)} m local relief`);
  }
  if (geometry.groundCover.length) {
    const counts = Object.fromEntries([...new Set(geometry.groundCover.map((sample) => sample.className))].map((className) => [className, geometry.groundCover.filter((sample) => sample.className === className).length]));
    console.log(`Ground cover: ${geometry.groundCover.length} samples ${JSON.stringify(counts)}`);
  }

  // Street imagery is discovered for facade alignment and camera framing
  // only. Images are never downloaded or analyzed: there is no vision step.
  const candidatePoolLimit = Math.max(options.imageLimit * 3, 8);
  const discovered: StreetImageCandidate[] = [];

  if (options.imageryProviders.includes("google")) {
    const google = await findGoogleStreetViewImages(point, {
      radiusM: options.radiusM,
      selectedLimit: candidatePoolLimit,
      candidateLimit: Math.max(candidatePoolLimit * 4, 30),
    }).catch((error) => {
      console.warn(`Google Street View research discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      return [] as StreetImageCandidate[];
    });
    discovered.push(...google);
  }

  if (options.imageryProviders.includes("mapillary")) {
    const mapillary = await findMapillaryImages(point, {
      radiusM: options.radiusM,
      selectedLimit: candidatePoolLimit,
    }).catch((error) => {
      console.warn(`Mapillary discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      return [] as StreetImageCandidate[];
    });
    discovered.push(...mapillary);
  }

  if (options.imageryProviders.includes("kartaview")) {
    const kartaView = await findKartaViewImages(point, {
      radiusM: options.radiusM,
      selectedLimit: candidatePoolLimit,
    }).catch((error) => {
      console.warn(`KartaView discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      return [] as StreetImageCandidate[];
    });
    discovered.push(...kartaView);
  }

  const candidatePool = selectDistinctStreetImages(
    rankStreetImages(discovered, point, options.radiusM),
    candidatePoolLimit,
    10,
  );
  console.log(`Street-image candidate pool: ${candidatePool.length} (positions only, no downloads, no analysis)`);
  candidatePool.forEach((image, index) => console.log(`  ${index + 1}. ${image.provider}:${image.id} score=${(image.score ?? 0).toFixed(3)} distance=${(image.distanceToTargetM ?? 0).toFixed(1)}m`));

  const imagery = candidatePool.slice(0, options.imageLimit);
  const model = fuseSiteModel(options.address, geometry, imagery);

  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, `${JSON.stringify(model, null, 2)}\n`, "utf8");
  console.log(`Wrote ${options.output}`);

  if (options.analysisOutput) {
    const analysis = {
      generatedAt: new Date().toISOString(),
      target: { address: options.address, ...point },
      options: {
        radiusM: options.radiusM,
        imageLimit: options.imageLimit,
        imageryProviders: options.imageryProviders,
      },
      primaryBuilding: primary,
      rankedImagery: candidatePool,
      attemptedImagery: imagery,
      warnings: model.warnings,
    };
    await mkdir(dirname(options.analysisOutput), { recursive: true });
    await writeFile(options.analysisOutput, `${JSON.stringify(analysis, null, 2)}\n`, "utf8");
    console.log(`Wrote ${options.analysisOutput}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
