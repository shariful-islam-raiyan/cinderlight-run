# Cinderlight Run trailer (Remotion, separate from the game)

Remotion 4.0.548, 40 s, 1280x720, 30 fps. Uses stills from `public/shots/` (copied from `screenshots/final/`).

```
cd trailer
npm install
npm run render      # writes out/trailer.mp4 (uses /usr/bin/google-chrome on Linux)
```
Windows: edit the `render` script in package.json and replace `--browser-executable=...` with `--browser-executable="C:\Program Files\Google\Chrome\Application\chrome.exe"`, or remove the flag to let Remotion download its own browser.

Honest note: this trailer is built from stills captured by the game's own headless (software GL) screenshot tool with Ken-Burns motion, NOT a live gameplay recording. A real-GPU gameplay capture would replace `public/shots` or add video clips. No audio is included.
