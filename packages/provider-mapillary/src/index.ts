import type { Coordinate, StreetImageCandidate } from "@officeadmin-geo/site-twin-core";
import { rankStreetImages, selectDistinctStreetImages } from "@officeadmin-geo/site-twin-core";

export const MAPILLARY_PROVIDER_ID = "mapillary";
export const MAPILLARY_IMAGES_API_URL = "https://graph.mapillary.com/images";
export const MAPILLARY_ACCESS_TOKEN_ENV = "MAPILLARY_ACCESS_TOKEN";
export const MAPILLARY_DEFAULT_FIELDS = [
  "id",
  "captured_at",
  "compass_angle",
  "computed_compass_angle",
  "geometry",
  "computed_geometry",
  "sequence",
  "thumb_2048_url",
  "thumb_1024_url",
  "thumb_256_url",
  "is_pano",
] as const;

const METERS_PER_DEGREE_LATITUDE = 111_320;
const DEGREES_TO_RADIANS = Math.PI / 180;
const MIN_COS_LATITUDE = 1e-6;
const MAX_LATITUDE_DEG = 90;
const MAX_LONGITUDE_DEG = 180;
const MAPILLARY_MAX_BBOX_HALF_SPAN_DEG = 0.045;
const FULL_CIRCLE_DEG = 360;
const DEFAULT_RADIUS_M = 500;
const DEFAULT_CANDIDATE_LIMIT = 100;
const DEFAULT_SELECTED_LIMIT = 4;
const DEFAULT_MAX_HEADING_ERROR_DEG = 55;
const DEFAULT_MIN_SEPARATION_M = 12;

export interface MapillaryPointGeometry {
  type?: string;
  coordinates?: [number, number];
}

export interface MapillaryImageFeature {
  id: string | number;
  captured_at?: number | string | null;
  compass_angle?: number | null;
  computed_compass_angle?: number | null;
  geometry?: MapillaryPointGeometry | null;
  computed_geometry?: MapillaryPointGeometry | null;
  sequence?: string | { id?: string | number } | null;
  thumb_2048_url?: string | null;
  thumb_1024_url?: string | null;
  thumb_256_url?: string | null;
  is_pano?: boolean | null;
}

export interface MapillaryImagesResponse {
  data?: MapillaryImageFeature[];
}

export interface MapillaryBoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface MapillarySearchOptions {
  accessToken?: string;
  radiusM?: number;
  candidateLimit?: number;
  selectedLimit?: number;
  maxHeadingErrorDeg?: number;
  minSeparationM?: number;
  includePanoramas?: boolean;
  fetchImpl?: typeof fetch;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function normalizeHeading(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return ((value % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
}

function normalizeCapturedAt(value: number | string | null | undefined): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value.trim();
  }
  return undefined;
}

function extractSequenceId(sequence: MapillaryImageFeature["sequence"]): string | undefined {
  if (typeof sequence === "string" && sequence.trim()) return sequence.trim();
  if (sequence && typeof sequence === "object" && sequence.id != null) return String(sequence.id);
  return undefined;
}

function extractCoordinates(feature: MapillaryImageFeature): Coordinate | undefined {
  const coords = feature.computed_geometry?.coordinates ?? feature.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return undefined;
  const longitude = Number(coords[0]);
  const latitude = Number(coords[1]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  return { latitude, longitude };
}

export function computeMapillaryBoundingBox(target: Coordinate, radiusM: number): MapillaryBoundingBox {
  const safeRadiusM = Math.max(1, radiusM);
  const latDelta = Math.min(safeRadiusM / METERS_PER_DEGREE_LATITUDE, MAPILLARY_MAX_BBOX_HALF_SPAN_DEG);
  const cosLat = Math.max(Math.abs(Math.cos(target.latitude * DEGREES_TO_RADIANS)), MIN_COS_LATITUDE);
  const lonDelta = Math.min(safeRadiusM / (METERS_PER_DEGREE_LATITUDE * cosLat), MAPILLARY_MAX_BBOX_HALF_SPAN_DEG);
  return {
    west: clamp(target.longitude - lonDelta, -MAX_LONGITUDE_DEG, MAX_LONGITUDE_DEG),
    south: clamp(target.latitude - latDelta, -MAX_LATITUDE_DEG, MAX_LATITUDE_DEG),
    east: clamp(target.longitude + lonDelta, -MAX_LONGITUDE_DEG, MAX_LONGITUDE_DEG),
    north: clamp(target.latitude + latDelta, -MAX_LATITUDE_DEG, MAX_LATITUDE_DEG),
  };
}

export function normalizeMapillaryImage(feature: MapillaryImageFeature): StreetImageCandidate | undefined {
  const coordinates = extractCoordinates(feature);
  const imageUrl = feature.thumb_2048_url ?? feature.thumb_1024_url ?? feature.thumb_256_url ?? undefined;
  if (!coordinates || !imageUrl) return undefined;

  const id = String(feature.id);
  const headingDeg = normalizeHeading(feature.computed_compass_angle ?? feature.compass_angle);
  const capturedAt = normalizeCapturedAt(feature.captured_at);
  const sequenceId = extractSequenceId(feature.sequence);
  const thumbnailUrl = feature.thumb_1024_url ?? feature.thumb_256_url ?? undefined;
  const isPano = Boolean(feature.is_pano);

  return {
    id,
    provider: MAPILLARY_PROVIDER_ID,
    sequenceId,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    headingDeg,
    capturedAt,
    imageUrl,
    thumbnailUrl,
    provenance: {
      provider: MAPILLARY_PROVIDER_ID,
      featureId: id,
      sourceUrl: imageUrl,
      capturedAt,
      details: {
        isPano,
        usedComputedGeometry: Boolean(feature.computed_geometry?.coordinates),
        usedComputedCompassAngle: typeof feature.computed_compass_angle === "number" && Number.isFinite(feature.computed_compass_angle),
      },
    },
  };
}

export async function findMapillaryImages(
  target: Coordinate,
  options: MapillarySearchOptions = {},
): Promise<StreetImageCandidate[]> {
  const accessToken = (options.accessToken ?? process.env[MAPILLARY_ACCESS_TOKEN_ENV] ?? "").trim();
  if (!accessToken) {
    throw new Error(`Mapillary access token is required (set ${MAPILLARY_ACCESS_TOKEN_ENV} or pass accessToken)`);
  }

  const radiusM = options.radiusM ?? DEFAULT_RADIUS_M;
  const candidateLimit = options.candidateLimit ?? DEFAULT_CANDIDATE_LIMIT;
  const selectedLimit = options.selectedLimit ?? DEFAULT_SELECTED_LIMIT;
  const maxHeadingErrorDeg = options.maxHeadingErrorDeg ?? DEFAULT_MAX_HEADING_ERROR_DEG;
  const minSeparationM = options.minSeparationM ?? DEFAULT_MIN_SEPARATION_M;
  const includePanoramas = options.includePanoramas ?? true;
  const fetchFn = options.fetchImpl ?? fetch;

  const bbox = computeMapillaryBoundingBox(target, radiusM);
  const url = new URL(MAPILLARY_IMAGES_API_URL);
  url.searchParams.set("fields", MAPILLARY_DEFAULT_FIELDS.join(","));
  url.searchParams.set("bbox", `${bbox.west.toFixed(6)},${bbox.south.toFixed(6)},${bbox.east.toFixed(6)},${bbox.north.toFixed(6)}`);
  url.searchParams.set("limit", String(candidateLimit));

  const response = await fetchFn(url, {
    headers: {
      Accept: "application/json",
      Authorization: `OAuth ${accessToken}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Mapillary nearby image query failed with ${response.status}`);
  }

  const payload = (await response.json()) as MapillaryImagesResponse;
  const rawFeatures = Array.isArray(payload.data) ? payload.data.slice(0, candidateLimit) : [];
  const normalized = rawFeatures
    .map(normalizeMapillaryImage)
    .filter((candidate): candidate is StreetImageCandidate => Boolean(candidate))
    .filter((candidate) => includePanoramas || candidate.provenance?.details?.isPano !== true);

  const ranked = rankStreetImages(normalized, target, radiusM);
  const facingTarget = ranked.filter((candidate) => {
    const isPano = candidate.provenance?.details?.isPano === true;
    return isPano || candidate.headingErrorDeg == null || candidate.headingErrorDeg <= maxHeadingErrorDeg;
  });

  return selectDistinctStreetImages(facingTarget, selectedLimit, minSeparationM);
}
