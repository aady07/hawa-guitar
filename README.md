# Hawa Guitar

Play the air. Pinch with both hands to make a string, flick it to play. All you need is a webcam, or just a mouse or touchscreen.

*Hawa* means *air* in Hindi.

## What it does

- **Make strings in the air.** Pull your hands apart for lower notes, closer for higher.
- **Learn songs.** The next string glows gold and the song waits for you. Easy mode silences every other string, so you cannot hit a wrong note.
- **Send a tune to a friend.** Your tune is packed into a link. They open it and learn it note by note. There is no server or account behind it.
- **Record a reel.** Saves a vertical video with sound.
- **Four sounds and five scales**, including sitar, Raag Bhupali and Raag Bhairav.

Songs: Ode to Joy, Twinkle Twinkle, Jingle Bells, a Raag Bhupali exercise, Auld Lang Syne, Happy Birthday.

## Run it

```bash
npm start   # then open http://localhost:8765 (needs Python 3)
npm test    # needs Node 22
```

There is nothing to install or build. Cameras only work on `localhost` or `https://`.

## Privacy

Camera video is processed in the browser and never uploaded. MediaPipe normally sends usage metrics to Google. The page's Content Security Policy blocks every outside connection, including that one.

## Add a song

Add a line to `SONGS` in `web/js/songs.js`. Notes look like `C4 D4:0.5 E4:2` (name, octave, then beats). Use at most eight different notes.

## Code

| File | Job |
|---|---|
| `web/js/engine.js` | Hand points to strings and plucks |
| `web/js/songs.js` | Songs, string layout, tune links |
| `web/js/audio.js`, `pluck-worklet.js` | Sound (Karplus-Strong, no samples) |
| `web/js/render.js` | Drawing |
| `web/js/hand-worker.js` | MediaPipe in its own thread |
| `web/js/main.js` | Connects everything |

## Deploy

Push to `main`. GitHub Actions runs the tests, then moves the `release` branch. The server checks that branch every minute and switches to the new version in one step. GitHub holds no server keys.

For a new server (Amazon Linux 2023 with nginx, ports 80 and 443 open), copy `deploy/` to it and run:

```bash
sudo ./setup.sh your.domain.com https://github.com/you/your-repo
```

To roll back, revert the commit on `main` and push.

## Credits

Adapted from [profdayat/air-guitar-hand-tracking](https://github.com/profdayat/air-guitar-hand-tracking) (MIT). Hand tracking by [Google MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (Apache 2.0, see `web/vendor/`).

MIT licensed.
