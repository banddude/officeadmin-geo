import { describe, expect, it, vi } from "vitest";
import {
  computeMapillaryBoundingBox,
  findMapillaryImages,
  MAPILLARY_PROVIDER_ID,
  normalizeMapillaryImage,
  type MapillaryImageFeature,
} from "./index";

const CORRALITAS = { latitude: 34.09962, longitude: -118.25278 };

describe("computeMapillaryBoundingBox", () => {
  it("computes a symmetric bounding box scaled for latitude", () => {
    const bbox = computeMapillaryBoundingBox(CORRALITAS, 250);
    expect(bbox.north).toBeGreaterThan(CORRALITAS.latitude);
    expect(bbox.south).toBeLessThan(CORRALITAS.latitude);
    expect(bbox.east).toBeGreaterThan(CORRALITAS.longitude);
    expect(bbox.west).toBeLessThan(CORRALITAS.longitude);
    expect(bbox.east - CORRALITAS.longitude).toBeGreaterThan(bbox.north - CORRALITAS.latitude);
  });

  it("clamps oversized radii to stay within Mapillary bbox limits", () => {
    const bbox = computeMapillaryBoundingBox(CORRALITAS, 50_000);
    expect(bbox.north - bbox.south).toBeLessThanOrEqual(0.091);
    expect(bbox.east - bbox.west).toBeLessThanOrEqual(0.091);
  });
});

describe("normalizeMapillaryImage", () => {
  it("prefers computed geometry and computed compass angle with provenance metadata", () => {
    const feature: MapillaryImageFeature = {
      id: "12345",
      captured_at: 1_710_000_000_000,
      compass_angle: 10,
      computed_compass_angle: -15,
      geometry: { type: "Point", coordinates: [-118.253, 34.099] },
      computed_geometry: { type: "Point", coordinates: [-118.2528, 34.0995] },
      sequence: "seq-abc",
      thumb_2048_url: "https://example.com/2048.jpg",
      thumb_1024_url: "https://example.com/1024.jpg",
      is_pano: false,
    };

    const candidate = normalizeMapillaryImage(feature);
    expect(candidate).toBeDefined();
    expect(candidate?.provider).toBe(MAPILLARY_PROVIDER_ID);
    expect(candidate?.latitude).toBe(34.0995);
    expect(candidate?.longitude).toBe(-118.2528);
    expect(candidate?.headingDeg).toBe(345);
    expect(candidate?.sequenceId).toBe("seq-abc");
    expect(candidate?.capturedAt).toBe(new Date(1_710_000_000_000).toISOString());
    expect(candidate?.imageUrl).toBe("https://example.com/2048.jpg");
    expect(candidate?.thumbnailUrl).toBe("https://example.com/1024.jpg");
    expect(candidate?.provenance?.details).toEqual({
      isPano: false,
      usedComputedGeometry: true,
      usedComputedCompassAngle: true,
    });
  });

  it("returns undefined when coordinates or image URLs are missing", () => {
    expect(normalizeMapillaryImage({ id: "no-coords", thumb_1024_url: "https://example.com/a.jpg" })).toBeUndefined();
    expect(
      normalizeMapillaryImage({
        id: "no-url",
        geometry: { type: "Point", coordinates: [-118.2528, 34.0995] },
      }),
    ).toBeUndefined();
  });

  it("extracts sequence id from object-shaped sequence payloads", () => {
    const candidate = normalizeMapillaryImage({
      id: 99,
      geometry: { type: "Point", coordinates: [-118.2528, 34.0995] },
      sequence: { id: 777 },
      thumb_256_url: "https://example.com/256.jpg",
    });
    expect(candidate?.sequenceId).toBe("777");
    expect(candidate?.imageUrl).toBe("https://example.com/256.jpg");
  });
});

describe("findMapillaryImages", () => {
  it("throws a clear error when no access token is provided", async () => {
    const previous = process.env.MAPILLARY_ACCESS_TOKEN;
    delete process.env.MAPILLARY_ACCESS_TOKEN;
    try {
      await expect(findMapillaryImages(CORRALITAS)).rejects.toThrow(/MAPILLARY_ACCESS_TOKEN/);
    } finally {
      if (previous !== undefined) process.env.MAPILLARY_ACCESS_TOKEN = previous;
    }
  });

  it("queries Mapillary Graph API, filters away-facing directional shots, and preserves panoramas", async () => {
    const features: MapillaryImageFeature[] = [
      {
        id: "facing-north",
        captured_at: 1_720_000_000_000,
        computed_compass_angle: 0,
        computed_geometry: { type: "Point", coordinates: [-118.25278, 34.0994] },
        sequence: "seq-1",
        thumb_2048_url: "https://example.com/facing-north.jpg",
        is_pano: false,
      },
      {
        id: "facing-away",
        captured_at: 1_720_000_000_000,
        computed_compass_angle: 180,
        computed_geometry: { type: "Point", coordinates: [-118.25278, 34.09945] },
        sequence: "seq-2",
        thumb_2048_url: "https://example.com/facing-away.jpg",
        is_pano: false,
      },
      {
        id: "pano-nearby",
        captured_at: 1_720_000_000_000,
        computed_compass_angle: 180,
        computed_geometry: { type: "Point", coordinates: [-118.2525, 34.09962] },
        sequence: "seq-3",
        thumb_2048_url: "https://example.com/pano.jpg",
        is_pano: true,
      },
    ];

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: features }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const results = await findMapillaryImages(CORRALITAS, {
      accessToken: "test-token",
      radiusM: 200,
      selectedLimit: 4,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(requestUrl.origin + requestUrl.pathname).toBe("https://graph.mapillary.com/images");
    expect(requestUrl.searchParams.get("bbox")).toBeTruthy();
    expect(requestUrl.searchParams.get("fields")).toContain("thumb_2048_url");
    expect((requestInit.headers as Record<string, string>).Authorization).toBe("OAuth test-token");

    const ids = results.map((item) => item.id);
    expect(ids).toContain("facing-north");
    expect(ids).toContain("pano-nearby");
    expect(ids).not.toContain("facing-away");

    const withoutPanos = await findMapillaryImages(CORRALITAS, {
      accessToken: "test-token",
      includePanoramas: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(withoutPanos.map((item) => item.id)).toEqual(["facing-north"]);
  });

  it("returns an empty array when Mapillary reports no coverage", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const results = await findMapillaryImages(CORRALITAS, {
      accessToken: "test-token",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(results).toEqual([]);
  });

  it("throws on non-OK HTTP responses", async () => {
    const fetchMock = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    await expect(
      findMapillaryImages(CORRALITAS, {
        accessToken: "bad-token",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/401/);
  });
});
