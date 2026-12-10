import type {
  GeoMapLayerVisibility,
  MapRoute,
  MapSite,
  MapTechnician,
} from "@officeadmin-geo/geo-types";

export const DEFAULT_STALE_AFTER_MS = 15 * 60 * 1000;
const UNKNOWN_STATUS = "unknown";
const DEFAULT_HEADING_DEGREES = 0;
const MIN_ROUTE_POINTS = 2;

export const MAPBOX_LAYER_IDS = {
  SITE_CLUSTERS: "oa-site-clusters",
  SITE_CLUSTER_COUNT: "oa-site-cluster-count",
  SITES: "oa-sites",
  SITE_LABELS: "oa-site-labels",
  TECHNICIANS: "oa-technicians",
  TECHNICIAN_HEADING: "oa-technician-heading",
  TECHNICIAN_LABELS: "oa-technician-labels",
  ROUTES: "oa-routes",
} as const;

export type MapboxLayerId = (typeof MAPBOX_LAYER_IDS)[keyof typeof MAPBOX_LAYER_IDS];
export type MapboxVisibilityValue = "visible" | "none";

export const DEFAULT_LAYER_VISIBILITY: Readonly<GeoMapLayerVisibility> = {
  sites: true,
  technicians: true,
  routes: true,
  labels: true,
};

export interface TechnicianGeoJSONOptions {
  nowMs?: number;
  staleAfterMs?: number;
}

export function isTechnicianLocationStale(
  lastUpdatedAt: string | undefined,
  nowMs: number,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
): boolean {
  if (!lastUpdatedAt) return true;
  const locationTime = Date.parse(lastUpdatedAt);
  if (!Number.isFinite(locationTime)) return true;
  return nowMs - locationTime > staleAfterMs;
}

export function sitesToGeoJSON(sites: MapSite[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: sites.map((site) => ({
      type: "Feature",
      id: site.id,
      geometry: {
        type: "Point",
        coordinates: [site.longitude, site.latitude],
      },
      properties: {
        id: site.id,
        name: site.name,
        status: site.status ?? UNKNOWN_STATUS,
        category: site.category ?? "",
      },
    })),
  };
}

export function techniciansToGeoJSON(
  technicians: MapTechnician[],
  options: TechnicianGeoJSONOptions = {},
): GeoJSON.FeatureCollection {
  const nowMs = options.nowMs ?? Date.now();
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;

  return {
    type: "FeatureCollection",
    features: technicians.map((technician) => ({
      type: "Feature",
      id: technician.id,
      geometry: {
        type: "Point",
        coordinates: [technician.longitude, technician.latitude],
      },
      properties: {
        id: technician.id,
        name: technician.name,
        heading: technician.heading ?? DEFAULT_HEADING_DEGREES,
        stale: isTechnicianLocationStale(technician.lastUpdatedAt, nowMs, staleAfterMs),
        status: technician.status ?? UNKNOWN_STATUS,
      },
    })),
  };
}

export function routesToGeoJSON(routes: MapRoute[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: routes
      .filter((route) => route.points.length >= MIN_ROUTE_POINTS)
      .map((route) => ({
        type: "Feature",
        id: route.id,
        geometry: {
          type: "LineString",
          coordinates: route.points.map((point) => [point.longitude, point.latitude]),
        },
        properties: {
          id: route.id,
          technicianId: route.technicianId ?? "",
        },
      })),
  };
}

export function resolveLayerVisibility(
  visibility?: Partial<GeoMapLayerVisibility>,
): GeoMapLayerVisibility {
  return {
    sites: visibility?.sites ?? DEFAULT_LAYER_VISIBILITY.sites,
    technicians: visibility?.technicians ?? DEFAULT_LAYER_VISIBILITY.technicians,
    routes: visibility?.routes ?? DEFAULT_LAYER_VISIBILITY.routes,
    labels: visibility?.labels ?? DEFAULT_LAYER_VISIBILITY.labels,
  };
}

function toMapboxVisibility(visible: boolean): MapboxVisibilityValue {
  return visible ? "visible" : "none";
}

export function getMapboxLayerVisibilities(
  visibility?: Partial<GeoMapLayerVisibility>,
): Record<MapboxLayerId, MapboxVisibilityValue> {
  const resolved = resolveLayerVisibility(visibility);
  return {
    [MAPBOX_LAYER_IDS.SITE_CLUSTERS]: toMapboxVisibility(resolved.sites),
    [MAPBOX_LAYER_IDS.SITE_CLUSTER_COUNT]: toMapboxVisibility(resolved.sites),
    [MAPBOX_LAYER_IDS.SITES]: toMapboxVisibility(resolved.sites),
    [MAPBOX_LAYER_IDS.SITE_LABELS]: toMapboxVisibility(resolved.sites && resolved.labels),
    [MAPBOX_LAYER_IDS.TECHNICIANS]: toMapboxVisibility(resolved.technicians),
    [MAPBOX_LAYER_IDS.TECHNICIAN_HEADING]: toMapboxVisibility(resolved.technicians),
    [MAPBOX_LAYER_IDS.TECHNICIAN_LABELS]: toMapboxVisibility(
      resolved.technicians && resolved.labels,
    ),
    [MAPBOX_LAYER_IDS.ROUTES]: toMapboxVisibility(resolved.routes),
  };
}
