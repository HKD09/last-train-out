# Last Train Out

A first-person zombie shooter on an underground metro line modelled on Mumbai's Aqua Line (Line 3). Clear the platform, board the train when it pulls in, ride the tunnel to the next station, and do it again. The line falls apart as you go: lights fail, the announcements break up, the power goes. The run ends when you die.

![A zombie on a marble metro platform with glass platform doors, under a slatted wooden ceiling](preview.jpg)

## Play

**[Play in your browser](https://hkd09.github.io/last-train-out/)**

- Use **Google Chrome on a computer** with a keyboard and a mouse or trackpad. It does not work on phones or tablets, and other browsers are untested.
- The first load fetches about 30 MB, so give it a little while. In the background the page then keeps a full copy of the game (about 40 MB), so it can play with no internet.
- Turn the sound on: the platforms and the train announce themselves in Marathi, Hindi and English.

**Install it as an app:** open the link in Chrome, then choose **⋮ › Cast, save, and share › Install page as app…**. Last Train Out then opens in its own window from the Dock, Launchpad or Spotlight, and plays with no internet once it has been opened online one time. When a new version is published, it downloads quietly and takes over the next time you open the game.

Another way to keep a copy: download [last-train-out-offline.html](https://hkd09.github.io/last-train-out/last-train-out-offline.html) (right-click, **Save Link As**) and open the saved file in Chrome. The whole game is inside that one file.

## Controls

| Action | Keys |
|---|---|
| Move | **W A S D** |
| Look | Mouse or trackpad |
| Fire | Click, or hold **V** |
| Aim down the sights | Hold right-click, or press **E** |
| Reload | **R** |
| Weapons | **1** pistol, **2** shotgun, **3** carbine, **4** rocket launcher, **Q** next |
| Sit down or stand up on the train | **G** |
| Jump | **Space** |
| Crouch | Hold **C** |
| Sprint | Hold **Shift** |
| Torch | **F** |
| Pause | **Esc** |
| Mute | **M** |
| Show the frame rate | **P** |

The start and pause screens let you set the picture quality, how fast the view turns, and the volume. If the picture is not smooth, pick a lower quality there.

## What to expect

- **Nine stations along the real line, in order,** from Cuffe Parade north: mirror-polished stone floors, full-height glass platform doors, big clad columns with name discs, signs in Marathi and English. Each has its own stone and light, and the deeper you go, the worse it gets: flickering strips, emergency lighting, smoke, standing water, darkness.
- **The zombies are commuters,** six different people: an office worker, a college student, a delivery rider, an older man in a kurta, a woman in a salwar kameez and a woman in a blazer. They come as walkers, runners, crawlers, bloaters and brutes, down the stairs and escalators and along the platform; only a few can reach you at once while the rest close in around you.
- **The train:** three cars with steel benches you can sit on, poles and straps that swing as it pulls away and brakes, windows that crumble into beads when shot, and light sections that die.
- **The doors close on the late ones.** As the train is about to leave, more come running. Some make it aboard and ride with you; the rest pound on the glass as you pull away.
- **Things break.** Bullets chip marble, dent steel and crack glass. Rockets crater walls and columns, bring down ceiling slats, knock over stands and boards, kill the lights and shatter the platform doors. The damage stays.
- **Four weapons** with full reloads: pistol, pump shotgun, carbine and rocket launcher.

The first version's stations, built from scratch in code, are still there: add `?old=1` to the link.

## How it was made

- The stations, the train, the lighting, signs and sound are built in code with three.js. The zombies and weapons were made with scripts in Blender.
- The zombies' skin and clothes are photographs of invented people made with ChatGPT Images, projected onto the models. Their wounds, blood and decay are painted by the game's own scripts.
- The station announcements are spoken by ElevenLabs text-to-speech voices. The chime and the door beeps are made in code.
- Inspired by Mumbai Metro Line 3. The station names are real; the line logo, signs, posters and adverts are invented. This is a fan-made game, not connected with or endorsed by Mumbai Metro Rail Corporation.
- The readable source is in [`src/`](src); `game.js` is the same code packed into one file for a faster start.

## Credits

- [three.js](https://threejs.org) 0.170.0, MIT licence (see `vendor/three/LICENSE`).
- Impact sound samples by [Kenney](https://www.kenney.nl), public domain (CC0); see `assets/audio/KENNEY-LICENSE.txt`.
- The zombie bodies, clothes and eyes start from the MakeHuman base figure and asset packs through the MPFB add-on for Blender (CC0).
- Built with Claude.
