import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { SemanticSiteModel } from "@officeadmin-geo/site-twin-core";

const publicDir = resolve(import.meta.dirname, "../public");

describe("site-twin-demo Corralitas portable artifacts", () => {
  it("loads site-twin.json with valid geometry, provenance, and no local file paths", () => {
    const raw = readFileSync(resolve(publicDir, "site-twin.json"), "utf8");
    expect(raw).not.toMatch(/\/Users\/|\/home\/ubuntu\/|file:\/\//);

    const artifact = JSON.parse(raw) as SemanticSiteModel;
    expect(artifact.schemaVersion).toBe(1);
    expect(artifact.address).toContain("2629 Corralitas Dr");
    expect(artifact.geometry.parcel?.polygon.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(artifact.geometry.buildings.length).toBeGreaterThan(0);
    expect(artifact.geometry.primaryBuildingId).toBeTruthy();
    expect(
      artifact.geometry.buildings.some((b) => b.id === artifact.geometry.primaryBuildingId),
    ).toBe(true);
    expect(artifact.geometry.provenance.length).toBeGreaterThan(0);
  });

  it("loads site-twin.analysis.json aligned with the Corralitas target", () => {
    const raw = readFileSync(resolve(publicDir, "site-twin.analysis.json"), "utf8");
    const analysis = JSON.parse(raw) as {
      target?: { address?: string; latitude?: number; longitude?: number };
      primaryBuilding?: { id?: string };
      rankedImagery?: unknown[];
    };
    expect(analysis.target?.address).toContain("2629 Corralitas Dr");
    expect(Number.isFinite(analysis.target?.latitude)).toBe(true);
    expect(Number.isFinite(analysis.target?.longitude)).toBe(true);
    expect(analysis.primaryBuilding?.id).toBeTruthy();
    expect(Array.isArray(analysis.rankedImagery)).toBe(true);
  });
});
