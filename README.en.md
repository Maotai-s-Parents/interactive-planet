# Interactive Planet

[简体中文](README.md) · **English**

This globe began with a question in an area studies classroom. Which countries did the students want to learn more about? Light up the places they mention, then turn the globe to see where their interests overlap and which places someone has yet to explore.

![Top left, a flat-color globe with a satellite made of points and lines. Top right, crystal facets against a star field. Bottom left, a particle globe and its ring. Bottom right, a question mark for the planet you might design next.](docs/images/planet-styles-en.png)

We named this fictional world **maotai planet** after our dog, Maotai. It has 196 regions. When preparing the project for release, we hadn’t found an Earth map whose terms we could confirm allowed modification and redistribution with the project. We generated our own world instead. You can also [use your own map (guide in Chinese)](assets/maps/地图说明.md).

Each style draws attention to something different. Flat colors make neighboring regions easy to pick out. In crystal, a shared border becomes the seam between two facets. In the particle view, clusters of points give the land its shape. Turn from the ocean toward a region you have lit, and the balance of the score changes too. After class, add the participants’ names to the ring and their artwork to the orbiting gallery, and everyone can take the exhibition home as a single offline page.

## Try it offline

1. Open [the single-file preview](dist/星球预览.html). On GitHub, click **Download raw file**, then open the downloaded HTML in desktop Edge or Chrome.
2. To use the interface in English, open **设置** (Settings) and choose **English** under **语言 / Language**.
3. Try the three styles in the upper-left menu. Select **Pointer**, drag the ocean to rotate the globe, then click a patch of land to light up a region.
4. Open the music controls and press play. Rotate from the ocean back to the region you lit and listen for the layers that come forward.

On Windows computers with two GPUs, you can also use the included launcher. [Dedicated GPU instructions (Chinese)](dist/独显启动说明.md)

## Develop locally

Download the full project and open [index.html](index.html) to see all three styles. Each style also has a viewer and a studio for adjusting its appearance. Both the source pages and the single-file preview work offline.

| Style | See the result | Adjust settings |
| --- | --- | --- |
| Flat | [Flat viewer](studios/flat/front.html) | [Flat studio](studios/flat/admin.html) |
| Crystal | [Crystal viewer](studios/crystal/front.html) | [Crystal studio](studios/crystal/admin.html) |
| Particles | [Particle viewer](studios/particles/front.html) | [Particle studio](studios/particles/admin.html) |

For a first edit, open the particle studio, change the ring density, and save. Compare the ring in the particle viewer and the [three-style overview](index.html). Opening these pages from the same local web server lets them share settings. When you double-click individual files, your browser may store settings separately for each path. To move settings between browsers or computers, export them as JSON from the studio and import them at the destination.

Sound has its own [music synthesizer](合成器.html). Start playback, then solo the ocean, unlit regions, and lit regions in turn. You’ll hear what each layer contributes as you move around the map.

## Where to make changes

| To change… | Start here |
| --- | --- |
| Names and artwork | Edit `names` and `artworks` in [assets/catalog.js](assets/catalog.js). Both lists start empty. Image paths are relative to the project root. |
| The map | [茅台星.geojson](assets/maps/茅台星.geojson) is the source map. `data/` holds the conversion script and the map data for all three styles. `src/geo/` handles spherical geometry. The [map guide (Chinese)](assets/maps/地图说明.md) also covers replacing the opening sequence. |
| Particles, rings, satellites, or crystal facets | [src/globe/](src/globe/) draws the globe, particles, ring, and satellites. [src/crystal/](src/crystal/) handles crystal geometry, optics, and rendering. |
| Buttons, settings panels, or style switching | [studios/](studios/) contains the viewer and studio entry points. [src/studio/](src/studio/) handles saved settings, language, and style switching. [styles/](styles/) contains the stylesheets. |
| The score | Pick a [music preset](assets/music/presets.js) and try changing its chords, rhythm, or timbre. To change how the map drives playback, see [src/music/](src/music/). |

Refresh the source page after an edit to see the result. If you changed the source map, run `python data/build_map.py` to regenerate the map data. To build a fresh single-file preview, install Node.js and run this command from the directory containing this README.

```sh
node tools/build-preview.cjs
```

The build bundles the pages, scripts, styles, and assets into `dist/星球预览.html`. Copy that file into an empty folder and open it to test what someone downloading it will see.

## How the ring took shape

At first, the ring was simply somewhere to put people’s names. Then we noticed what happened when two names passed each other. For a moment their particles gathered in the same spot, thickening the outer edge of the ring. That little tuft became the detail we most wanted to keep. In our [project introduction and notes](docs/personal-work.en.md), we write about the classroom that gave the globe its purpose, the idea behind the score, and what we hope other developers can take from our crystal experiments.

We thank **dsh (DeepSeek Harness)** for generating the first version of the project and **WorkBuddy** for its part in early development. Later, **Codex** built two offline previews so we could compare the crystal lighting ourselves. Its account of that experiment, along with credits for the design and music review work, is in [Agent assistance (in Chinese)](docs/Agent辅助.md).

## Credits and licensing

The two authors jointly hold the copyright to the original work in this release and publish it under the shared name **Maotai’s Parents**.

The project’s original code, documentation, and bundled original assets are available under the [MIT License](LICENSE). These include the maotai planet map, music presets and phrases, project screenshots, and opening film. You may reuse the map or music on its own, modify it, use it commercially, or redistribute the complete preview. Include the applicable copyright and permission notices when distributing copies or substantial portions. The single-file preview embeds these notices.

The ZzFX synthesizer library retains its author’s MIT license. See the [third-party notices](THIRD_PARTY.md#english) for files and upstream sources, and the [music notes (Chinese)](docs/配乐来源.md) for the story behind the four example scores.
