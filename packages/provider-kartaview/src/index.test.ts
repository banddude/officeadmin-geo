import { afterEach, describe, expect, it, vi } from "vitest";
import { findKartaViewImages } from "./index";

describe("provider-kartaview", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes, enriches, filters by heading, and returns distinct street images", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/2.0/photo/101")) {
        return new Response(
          JSON.stringify({
            result: {
              data: {
                id: "101",
                lat: 34.1000,
                lng: -118.2500,
                heading: 0,
                imageProcUrl: "https://example.com/101-hd.jpg",
                dateAdded: "2026-06-01",
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/2.0/photo/102")) {
        return new Response(
          JSON.stringify({
            result: {
              data: {
                id: "102",
                lat: 34.1000,
                lng: -118.2500,
                heading: 180,
                imageProcUrl: "https://example.com/102-away.jpg",
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          result: {
            data: [
              { id: "101", lat: 34.1000, lng: -118.2500, fileurlTh: "https://example.com/101-th.jpg", sequenceId: "seq-1" },
              { id: "102", lat: 34.1000, lng: -118.2500, fileurlTh: "https://example.com/102-th.jpg", sequenceId: "seq-2" },
              { id: "bad", lat: "NaN", lng: -118.2500, fileurlTh: "https://example.com/bad.jpg" },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const results = await findKartaViewImages(
      { latitude: 34.1002, longitude: -118.2500 },
      { radiusM: 200, selectedLimit: 4, maxHeadingErrorDeg: 45 },
    );

    expect(fetchMock).toHaveBeenCalled();
    expect(results.length).toBe(1);
    expect(results[0]?.id).toBe("101");
    expect(results[0]?.imageUrl).toBe("https://example.com/101-hd.jpg");
    expect(results[0]?.provenance?.provider).toBe("kartaview");
  });

  it("throws on non-OK HTTP responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("error", { status: 503 }));
    await expect(
      findKartaViewImages({ latitude: 34.1, longitude: -118.25 }),
    ).rejects.toThrow("503");
  });
});
