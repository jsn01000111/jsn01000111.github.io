# Web Boy

A retro handheld emulator that runs in the browser. It plays your own `.gb` and `.gbc` ROM files, and it was built mainly for phones and tablets.

## Features

- **Classic handheld look**: grey shell with a curved corner, screen bezel with a power LED, a slanted A/B pad, rubber Start/Select buttons and a speaker grille. It's all made with CSS, so there are no image files.
- **Fits any screen**: the whole console scales to the phone or window it's shown in.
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

- **Loading a cartridge**: tap the screen or the OFF•ON switch to choose a ROM. The power LED lights up while a game is running.
- **LCD screen effect**: the classic green screen with sharp pixels and a faint pixel grid.
- **Clear status messages**: loading and error messages appear on the game screen instead of pop-up alerts.
- **Sound**: works on phones after your first tap, since mobile browsers block audio until then.

## How to use

1. Open `index.html` in a browser. Use a phone for the best experience. On desktop, press **Continue to Emulator**.
2. Tap the screen and choose a `.gb` or `.gbc` ROM you own.
3. Play.

ROM files are not included. Only use games you have the right to use.

## Credits

- **Emulation core**: [WasmBoy](https://github.com/torch2424/wasmboy) by torch2424, licensed under GPL-3.0. It's loaded from the jsDelivr CDN.
- **Shell, layout, controls and UI**: JSN01000111.

## Disclaimer

This is a fan project. It is not affiliated with or endorsed by Nintendo. "Game Boy" is a trademark of Nintendo.

## License

Copyright (c) 2026 JSN01000111

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See <https://www.gnu.org/licenses/gpl-3.0.html>.
