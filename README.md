# Minecraft Seed Designer

A Persian, browser-based layout designer and seed finder for Minecraft Java 26.3.

## Run locally

Open `index.html` in a modern browser over HTTPS or from a local static server. The search engine loads JavaScript modules from the pinned Seedcraft MIT project and reads the selected official Minecraft game data from Mojang at runtime.

## Current features

- Interactive concept map with placeable markers.
- Village, mountain, forest, lake, river, cave, desert, stronghold, island, spawn, ocean, and ruined portal tools.
- Drag markers, rename them, set an approximate search radius, and assign priority.
- Autosave in browser local storage.
- Export a JSON blueprint.
- Search real Minecraft Java 26.3 seeds in a Web Worker.
- Exact structure-start filters for villages, strongholds, and ruined portals.
- Biome filters for mountain, forest, desert, ocean, and river regions.
- Results include the seed and matching coordinates. Search can be stopped at any time.

## Search engine and attribution

The exact 26.x world-generation and seed-finding implementation is loaded from the MIT-licensed [Seedcraft project](https://github.com/mrdarrengriffin/seedcraft), pinned to commit `1917f9da741124dc06f651ec2f288be850ca4ed1`. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The engine obtains the Java 26.3 game metadata and required world-generation data from Mojang at runtime, and caches the files in the browser. No Minecraft client jar or game assets are bundled in this repository.

## Accuracy and limitations

- The engine targets the vanilla Java 26.3 world generator. Forge itself does not normally change vanilla terrain generation, but mods that add or alter biomes, structures, or world generation are not included.
- Village, stronghold, and ruined-portal conditions are checked using the exact engine's structure placement and start logic.
- Mountain, forest, desert, ocean, and river filters are biome tests around the marker. Area tests sample the biome grid; they do not prove a specific 3D terrain silhouette.
- Cave interiors, exact lake shapes, island landforms, and the player's exact spawn block are not yet search constraints. Those markers are reported as unsupported or visual-only.
- Optional markers are not used as search conditions. All other supported markers are treated as required conditions.
- A search is open-ended until the selected number of results is found or the user stops it. Search time depends on how restrictive the map is and the computer's CPU.

## Next steps

- Add height-map and water-body shape constraints for lakes, islands, valleys, and mountain profiles.
- Add a dedicated cave-biome / underground search mode.
- Add priority scoring so preferred markers can rank candidates instead of acting as hard filters.
