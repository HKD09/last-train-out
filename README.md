# Last Train Out

A first-person zombie shooter set in abandoned subway stations. Clear the platform, board the train when it pulls in, ride through the tunnel to the next station, and do it again. Every stop is a different kind of station and a harder wave. The run ends when you die.

![A tiled subway platform lit by pools of light from ceiling lamps](preview.jpg)

## Play

**[Play in your browser](https://hkd09.github.io/last-train-out/)**

- Use **Google Chrome on a computer** with a keyboard and a mouse or trackpad. It does not work on phones or tablets, and other browsers are untested.
- The first load fetches about 15 MB, so give it a few seconds.
- Turn the sound on: every station announces itself.

To keep a copy that works with no internet, download [last-train-out-offline.html](https://hkd09.github.io/last-train-out/last-train-out-offline.html) (right-click, **Save Link As**) and open the saved file in Chrome. The whole game is inside that one file.

## Controls

| Action | Keys |
|---|---|
| Move | **W A S D** |
| Look | Mouse or trackpad |
| Fire | Click, or hold **V** |
| Aim down the sights | Hold right-click, or press **E** |
| Reload | **R** |
| Weapons | **1** pistol, **2** shotgun, **3** carbine, **4** rocket launcher, **Q** next |
| Jump | **Space** |
| Crouch | Hold **C** |
| Sprint | Hold **Shift** |
| Torch | **F** |
| Pause | **Esc** |
| Mute | **M** |
| Show the frame rate | **P** |

The start and pause screens let you set the picture quality, how fast the view turns, and the volume. If the picture is not smooth, pick a lower quality there.

## What to expect

- **Five kinds of station**, built by code, so no two stops are the same room.
- **Five kinds of zombie:** walkers, crawlers, runners, bloaters that burst into gas, and brutes. They come down the exit stairs, out of the tunnels and up over the platform edge, and across from the far platform.
- **Things break.** Bullets knock tiles off walls and tear posters down. Vending machines shatter and spill cans. Rockets blow holes in walls and in the train, and the damage stays.
- **Four weapons** with full reloads: pistol, pump shotgun, carbine and rocket launcher.

## How it was made

Everything in the game was made in code or with tools on one Mac: the stations, textures, signs, lighting and sound are generated when the page loads, and the zombie, arm and weapon models were built with scripts in Blender. No game engine, no downloaded art, no AI-generated images. The readable source is in [`src/`](src); `game.js` is the same code packed into one file for a faster start.

## Credits

- [three.js](https://threejs.org) 0.170.0, MIT licence (see `vendor/three/LICENSE`).
- Impact sound samples by [Kenney](https://www.kenney.nl), public domain (CC0); see `assets/audio/KENNEY-LICENSE.txt`.
- The zombie bodies start from the MakeHuman base figure through the MPFB add-on for Blender (CC0).
- Built with Claude.
