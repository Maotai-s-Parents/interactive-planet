# Interactive Planet · Project introduction (draft)

[中文原文](个人工作.md)

Zhu Zhuofan (朱卓帆) and Chen Tianyu (陈天宇) worked together to design a planet that you can rotate, light up, and sign with your name. They conceived it as a lightweight space for teaching and as a contribution to the development of area and country studies, an emerging discipline in China. Along the way, they developed several ways to render the planet, each with a different material character. The result brings together three visual styles, a score that changes with the view, and a small exhibition you can take offline. A class can work together, spend time exploring, and keep what it makes.

The example in the repository is **maotai planet**, a fictional world with 196 regions. It takes its name from the creators’ dog, Maotai, who also gave them their shared credit, “Maotai’s Parents.” When preparing the project for release, we hadn’t found an Earth map whose terms we could confirm allowed modification and redistribution with the repository. Generating our own world let us sidestep that copyright issue along with classroom disputes over real borders. To bring your own map, see `assets/maps/地图说明.md`.

A difficult episode over who the work belonged to made the authors particularly careful about copyright, attribution, and the terms of use. They prefer to leave the details private, but their position is simple. When drawing on someone else’s work, take only what is rightfully yours to use. Good work, in turn, finds its value when people can use it. That is why the authors chose an open-source release. They want people to learn from the project, reuse it, and make something new, while carrying its credits, sources, and license terms forward. Everyone is welcome to use and improve it under the license. The work still has authors and a history worth keeping.

## 1. Three planets, three ways to read a map

**Flat · A wall map you can put your hands on.** Each region is a solid block of color, edged with a clean line. A satellite made of dots and lines floats just beyond the globe. With the surface stripped of material effects, lighting, and ornament, your attention goes straight to which piece belongs where. Click a patch of land to light the region up. Click again to turn it off. Of the three, this one comes closest to a classroom wall map. It lends itself to identifying places, grouping them, and comparing them. The creators’ original aim was to see, in real time, which countries interested their students. Putting everyone’s answers on the globe makes a class’s interests easier to see at a glance than a written tally. This makes it especially useful in area studies and as an example of AI-assisted teaching.

**Crystal · Borders become facets.** The planet is a single gemstone. Its regions are inlaid pieces, and its borders are the seams where they meet. You can adjust the facet angles, the depth of the inlays, the refractive index, dispersion, seam width, edge curvature, ocean transparency, and reflections. These choices affect how you read the map. A deeper cut gives a boundary thickness. When a seam catches the light, you can see how two neighbors fit together. Stars show through the globe from behind. What you see here is how a single form is cut into pieces.

**Particles · Volume drawn with points.** Dense clusters of particles build up the land, with fewer points over the ocean. The changing density of the points in front and behind, together with fine lines of latitude and longitude, makes the curvature visible. A ring turns around the globe and a satellite follows its orbit. Regions have soft edges. Their outlines emerge as points gather. This view lends itself to teaching density, clustering, and continuous distributions, all of which can be hard to convey with blocks of color.

Each style has a viewer and a studio. Use the viewer to see the result and the studio to adjust its parameters. Once you save your settings, both the viewer and the three-style overview use them. You can do this without editing any code.

## 2. The ring gives names and artwork a place

The ring began with a simple wish to find somewhere to put the names.

Now it can carry two things: **names** and **artwork**. Names travel around the ring. When two meet, a little tuft of extra particles gathers beside them. We found that detail by trying things out, and it became the one we most wanted to keep. Artwork can travel in orbit around the planet, forming a small exhibition you can take away and open offline.

For a class, that answers two questions at once. Who took part? What did they make?

## 3. A score played by the map

The idea for the score came from *Teamfight Tactics: Remix Rumble*. I liked the way a player’s choice could bring another layer into the music. On the globe, I wanted to try a different gesture. How would it sound to turn from sea to land, then light up one of the regions there?

The ocean, unlit regions, and lit regions each got a voice of their own. You can listen to them one at a time while adjusting the mix. A part that sounds lovely on its own can still drown out another. In the end I had to go back to the globe, turn it myself, and listen for when each voice ought to enter and when it ought to ease away.

## 4. Why open the project

The designers felt that area studies classrooms had long needed a shared space where the whole class could take part and keep the results. A map in a slide deck stays still. Professional GIS software has extensive capabilities but takes time to set up for a class. Online whiteboards support collaboration, but their free-form canvases offer little to anchor the work to geographic coordinates or spatial relationships.

This project brings those needs together. **Three ways of depicting space** offer three ways to examine it, through color, facets, and point density. **A ring for names and artwork** puts the participants and their work in one place. **A score that follows the view** lets you hear where attention falls. And **a single offline file that needs no installation** fits the conditions of an actual classroom.

Copy `dist/星球预览.html` to a USB drive. On a lab computer with Edge or Chrome, a double-click opens it. To replace the names or artwork, edit `assets/catalog.js`. To replace the map, run `python data/build_map.py` and then rebuild. Teachers can do all of this offline, without touching the rendering code.

We first made this globe so we could ask a class, “Which countries are you interested in?” and then look together at how far apart those places are. We chose the MIT license, generated the example map ourselves, and documented our sources so that other teachers could bring their own maps and class lists. We also hope it finds its way beyond the classroom. A developer might come here just for the names moving around the ring, the score that responds to the map, or a reflection on a crystal facet. We’d love to see what someone makes with just that piece.

The crystal in particular took me through a lot of versions. In one, I copied the globe’s material settings onto the satellite. The little crystal still looked dull, even as it turned into the light. I tried a deeper color. Then, every time I turned the globe, the satellite was the first thing my eye went to. Eventually I got into the habit of fixing the camera and the lights, putting both crystals in the same frame, and changing one setting at a time so I could see where the highlight fell. That’s why we’re sharing the working code together with the controls we used. Even someone making an entirely different gemstone can turn ours in the light, pick a setup close to what they have in mind, and spend their time on the part they came to explore.

[Back to the project](../README.en.md)
