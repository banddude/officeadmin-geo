# Site Twin Vision Extraction — RETIRED

> **Retired Dec 10, 2026, per Mike's decision.** The Gemma (`gemma3:4b`)
> vision extractor that ran through local Ollama was removed from the
> Site Twin pipeline entirely. `packages/provider-ollama` is deleted, the
> reconstruct script no longer downloads or analyzes street images, and
> `packages/site-twin-core/src/fusion.ts` is deterministic only.
>
> This file is kept as a record of what the vision step used to do. Do not
> reintroduce a vision model without Mike's explicit approval.

## What the vision step used to do

The model was an extractor, not a scene generator: it turned each
automatically selected street-level image into a strict structured
observation (stories, roof type/color, facade colors/materials, window and
door positions, site features) that the fusion step voted over.

## What replaced it

Measured public data plus neutral defaults:

- LA County ArcGIS: parcel boundary, building footprint, measured height
  (Corralitas: 30.57 ft). Stories are derived from measured height at
  3.05 m per level.
- USGS EPQS terrain grid: slope and ground elevations.
- LARIAC7 land cover: tree canopy, grass/shrubs, paved frontage (the
  paved-frontage signal gates the street-level garage frontage).
- OpenStreetMap: roads and sidewalks.
- Street imagery is still discovered (Google Street View research,
  Mapillary, KartaView) but only for facade alignment and camera framing.
  Images are never downloaded or analyzed.

Appearance that maps do not encode (facade color, roof type, exact
openings) is rendered as plain neutral defaults and labeled as such in
the model warnings. No feature is invented: no red door, no colors, no
materials beyond the neutral defaults. See `docs/SITE_TWIN_DATA_SOURCES.md`
and `packages/site-twin-core/src/fusion.ts`.
