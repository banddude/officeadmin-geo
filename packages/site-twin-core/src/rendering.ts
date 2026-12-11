import type { SemanticSiteModel } from "./types";

/**
 * Representation selection, deterministic only. The vision-driven
 * "composed" representation was removed with Gemma (Dec 10, 2026).
 * A model renders from its measured massing volumes when they exist,
 * otherwise from the measured building shell.
 */
export function buildingRepresentation(model: Pick<SemanticSiteModel, "massing">): "massing" | "measured" {
  return model.massing?.volumes.length ? "massing" : "measured";
}

/** Never shorten a ground contact wall to make a hillside look less tall. */
export function terrainContactBottomY(topY: number, terrainY: number): number {
  return Math.min(topY - 0.05, terrainY - 0.05);
}
