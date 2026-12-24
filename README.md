# Minecraft Seed Designer

A Persian, browser-based world layout designer for Minecraft Java. The first milestone focuses on arranging and saving a world-generation blueprint.

## Run locally

Open `index.html` in a modern browser. No build step or package installation is required.

## Current features

- Interactive concept map with placeable markers.
- Village, mountain, forest, lake, river, cave, desert, stronghold, island, spawn, ocean, and ruined portal tools.
- Drag markers, rename them, set an approximate search radius, and assign priority.
- Autosave in browser local storage.
- Export a JSON blueprint with Java 26.3 / Forge target metadata.

## Important limitation

This first version is a **layout editor**, not yet a Minecraft world-generation or seed-verification engine. The map artwork is illustrative. Exported X/Z coordinates express the user's requested layout, but they are not proof that a seed contains those features at those coordinates. The app deliberately does not invent a seed or claim a candidate is verified.

## Planned next milestone

Integrate a world-generation search engine that can inspect actual Java 26.3 terrain and structure placement, then score candidate seeds against the exported blueprint. The engine must be version-compatible and must verify candidates before presenting them as matches.
