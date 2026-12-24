# Plan

A step is done when its automated checks pass and its screens have been looked at in both languages.

- [x] **1. Starts on a Mac.** One command installs, one runs. The demo player plays any lesson.
- [x] **2. Listens.** Tuner, sound check, timing calibration, wait mode, play mode, grading. Planted mistakes are caught.
- [x] **3. Watches.** Neck setup, hand tracking, magnifier, finger hints. Sound-only play keeps working.
- [x] **4. Feels like a game.** Full look, streak flames, results, best scores, replay.
- [ ] **5. YouTube to tab.** Download, transcription, correction editor, export to the site.

## What the checks are

- `npm run build` runs the types and the tests of the page: every exercise played by a synthetic guitar, clean and with planted mistakes, the neck tracker on a drawn neck, the tab editor, both languages.
- `pytest` runs the server, the exports, the fingering and a whole transcription.
- `npm run e2e` plays the real program in a real browser with a robot guitarist, and opens every screen in both languages, wide and narrow.
- GitHub runs the first two on Linux and the program's on macOS and Windows too, and installs it on a Mac the way a player does.

## Not checked yet

Step 5 is built and works from a file, with and without separating the guitar. For a YouTube link, the address, the title and the sound's location were read from a real video, but the sound itself has not been downloaded: the machine it was built on cannot reach YouTube's media servers. Tick it after one link works on a player's computer.

Only a real guitar, room and camera can check: that the thresholds suit the player's guitar and amp, that the timing feels fair, and that the camera sees the whole neck.
