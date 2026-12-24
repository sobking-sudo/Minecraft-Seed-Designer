# Minecraft Seed Designer

A Persian, browser-based layout designer and seed finder for Minecraft Java 26.3.

## Run locally

Open `index.html` in a modern browser over HTTPS or from a local static server. The search engine loads JavaScript modules from the pinned Seedcraft MIT project and reads the selected official Minecraft game data from Mojang at runtime.

## Current features

- Interactive concept map with placeable markers and autosave.
- Village, mountain, forest, lake, river, cave, desert, stronghold, island, spawn, ocean, and ruined portal tools.
- Drag markers, rename them, set an approximate search radius, and assign required / preferred / optional priority. New markers are required by default; the search panel can make every marker required in one click.
- Export a JSON blueprint.
- Search real Minecraft Java 26.3 seeds in 1–3 Web Workers.
- Exact structure-start filters for villages, strongholds, and ruined portals.
- Biome filters for mountain, forest, desert, ocean, and river regions. A biome marker requires both its exact anchor coordinate and a minimum share of biome samples across its search circle (mountain 8%, forest 15%, desert 12%, ocean 35%; sampled on a grid). Preferred biome markers are grouped, so both checks must pass to count as one preferred marker.
- When no structure marker is present, the engine samples random 64-bit seeds directly instead of wasting time scanning structure-layout families that cannot filter biome-only searches.
- Required markers are hard conditions. Preferred markers use a scored at-least-K condition (at least 60% of supported preferred markers must match in full); optional markers are skipped. New markers default to required. The builder respects the upstream 24-node query limit and reports markers it cannot include instead of silently dropping them.
- Results include the seed and matching coordinates. Search can be stopped at any time.
- Separate counters for seeds actually evaluated, candidate seed variants ruled out by the lower-48-bit structure-layout filter, structure layouts scanned, and evaluated seeds per second.

## Search engine and attribution

The exact 26.x world-generation and seed-finding implementation is loaded from the MIT-licensed [Seedcraft project](https://github.com/mrdarrengriffin/seedcraft), pinned to commit `1917f9da741124dc06f651ec2f288be850ca4ed1`. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The engine obtains Java 26.3 game metadata and required world-generation data from Mojang at runtime, and caches the files in the browser. No Minecraft client jar or game assets are bundled in this repository.

## Accuracy and limitations

- The engine targets the vanilla Java 26.3 world generator. Forge itself does not normally change vanilla terrain generation, but mods that add or alter biomes, structures, or world generation are not included.
- Village, stronghold, and ruined-portal conditions are checked using the exact engine's structure placement and start logic.
- Mountain, forest, desert, ocean, and river filters are biome tests around the marker. Area tests sample a biome grid (grid spacing depends on radius); they enforce a minimum sampled share, not connected-component continuity or a specific 3D terrain silhouette. Mountain remains a biome-category check, not a measured elevation/slope requirement.
- Cave interiors are not yet search constraints: the upstream evaluator checks surface biome columns, not cave biomes at underground Y levels. Exact lake shapes, island landforms, and the player's exact spawn block are also not yet search constraints. Those markers are reported as unsupported or visual-only.
- With structure conditions, a search begins from a cryptographically random 64-bit seed position, then searches candidate structure-layout families and verifies each surviving 64-bit candidate with the exact engine. Without structure conditions, it samples random 64-bit seeds directly, which is more appropriate for biome-only searches. Neither mode derives a mathematically unique seed directly from a drawn map.
- The "filtered" counter is not the same as seeds individually evaluated: each rejected structure layout rules out up to 65,536 upper-bit variants because structure placement depends on the lower 48 bits. The "evaluated" counter counts candidates actually passed to the seed evaluator.
- Parallel workers can improve throughput on multi-core CPUs, but additional workers use more CPU and memory. Two workers are the default; one to three can be selected.
- Search time depends on how restrictive the map is and the computer's CPU. It continues until the selected number of results is found or the user stops it.

## Next steps

- Add height-map and water-body shape constraints for lakes, islands, valleys, and mountain profiles.
- Add a dedicated cave-biome / underground search mode.
- Add true preferred-marker ranking and user-adjustable match thresholds.
