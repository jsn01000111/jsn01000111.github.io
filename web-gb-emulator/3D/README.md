# Web Boy

A retro handheld emulator that runs in the browser. It plays your own `.gb` and `.gbc` ROM files, and it was built mainly for phones and tablets.

## Features

- **Classic handheld look**: grey shell with a curved corner, screen bezel with a power LED, a slanted A/B pad, rubber Start/Select buttons and a speaker grille. It's all made with CSS, so there are no image files.
- **Fills the whole screen**: the console stretches to fit any phone or tablet, upright or sideways, and the game screen takes the biggest size that fits. Held sideways, it switches to D-pad | screen | A/B.
- **Full screen**: on Android, the address bar and navigation buttons hide on your first tap. The ⛶ button switches full screen on and off.
- **Install as an app**: add it to your home screen and it opens full screen with no browser bars (this is the way to get full screen on iPhone). It also works offline once it has been opened.
- **Save states**: **SAVE** stores your exact spot in the game and **LOAD** goes back to your latest save. Web Boy keeps one save slot per game in the browser, so saves survive closing the page.
- **3D mode**: the **3D** button turns the game screen into a little diorama. Every pixel becomes a block. Drag the screen to tilt it, and double-tap to reset the view.
  - **Sprite mode** (normal): Web Boy reads the Game Boy's video memory to find the sprites (characters, enemies, items) and the window layer (HUD, text boxes). Sprites stand tallest, the HUD becomes a raised panel, and background objects rise about half as much.
  - **Colour mode** (fallback, if the memory can't be read): colours that cover big areas (floors, walls, sky) stay flat and everything else is raised.
  - The message on screen shows which mode is active.
  - It works with any regular ROM, with no per-game profiles. It's inspired by [3DSen](https://geodstudio.net) and [3DGB](https://github.com/SuckDuck/3dgb), which use hand-made per-tile profiles instead. It uses plain WebGL, with no extra downloads.
- **Touch controls**:
  - A one-piece D-pad. Slide your thumb between directions, and press diagonals for 8-way movement.
  - You can hold several buttons at once (for example run + jump).
  - The D-pad tilts toward the direction you press, and buttons give a short vibration on supported phones.
  - Buttons release reliably, even if your finger slides off or you switch apps.
- **Keyboard controls** (desktop):

  | Game button | Keys                          |
  |-------------|-------------------------------|
  | D-pad       | Arrow keys / WASD             |
  | A           | Z                             |
  | B           | X                             |
  | Start       | Enter                         |
  | Select      | Shift / Backspace             |
  | Save state  | 1                             |
  | Load state  | 2                             |
  | 3D mode     | 3                             |
  | Full screen | F                             |

- **Loading a cartridge**: tap the screen or the OFF•ON switch to choose a ROM. The power LED lights up while a game is running.
- **LCD screen effect**: the classic green screen with sharp pixels and a faint pixel grid.
- **Clear status messages**: loading and error messages appear on the game screen instead of pop-up alerts.
- **Sound**: works on phones after your first tap, since mobile browsers block audio until then.

## How to use

1. Put all the files on a web host (for example GitHub Pages) and open the page. Use a phone for the best experience. On desktop, press **Continue to Emulator**.
2. Tap the screen and choose a `.gb` or `.gbc` ROM you own.
3. Play. Use **SAVE** / **LOAD** at the top to keep your progress.

**Full screen:**
- **Android:** tap anywhere and the bars hide. Or use the browser menu → **Add to Home screen / Install app**.
- **iPhone / iPad:** in Safari tap **Share** → **Add to Home Screen**, then open Web Boy from the home screen.

Install and offline mode only work when the page is served over `https://` (not opened as a local file).

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `style.css` | Look and layout |
| `emulator.js` | Controls, full screen, save states, ROM loading |
| `diorama.js` | 3D mode |
| `manifest.webmanifest` | Lets the page install as a full-screen app |
| `sw.js` | Offline support |
| `icons/` | Home-screen icons |

ROM files are not included. Only use games you have the right to use.

## Credits

- **Emulation core**: [WasmBoy](https://github.com/torch2424/wasmboy) by torch2424, licensed under GPL-3.0. It's loaded from the jsDelivr CDN.
- **Shell, layout, controls and UI**: JSN01000111.

## Disclaimer

This is a fan project. It is not affiliated with or endorsed by Nintendo. "Game Boy" is a trademark of Nintendo.

## License

Copyright (c) 2026 JSN01000111

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See <https://www.gnu.org/licenses/gpl-3.0.html>.
