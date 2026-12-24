# Architecture

Guitar Rock Gods is the practice companion of [my-guitar-learning-curve](https://github.com/arielik/my-guitar-learning-curve). It runs on the player's own computer, listens to the guitar, watches the fretting hand, and says what to fix.

## Three rules

1. **Sound decides, the camera explains.** A note is right or wrong because of what was heard. The camera can say "your finger is at fret 4, this is fret 3". It never fails a note.
2. **Nothing leaves the computer.** The server listens on 127.0.0.1 only. Sound and video stay in the page. The only outside connections are the ones the player asks for: installing the transcription tools and downloading a video.
3. **Playing never depends on the heavy parts.** Lessons work without Python's machine-learning packages, without a camera and without internet.

## Parts

```
browser page (frontend/, built into web/)          Python server (backend/)
  microphone -> worklet -> worker: analyzer          serves the page, models and samples
  grader / wait mode -> feedback                     transcription jobs, in their own process
  synth and transport (audio clock)                  saved scores, MIDI and text tab
  camera -> worker: hands and person mask
  neck tracker -> stage (WebGL and canvas)
```

| Decision | Why |
| --- | --- |
| Listening, watching and grading run in the page | Less delay than sending sound to Python, and nothing to install for them |
| Analysis runs in a worker, fed by a small worklet | The worklet shares its thread with the synth. Heavy work there would make the sound crackle |
| All timing uses the audio clock | A slow frame can never make a player "late" |
| Own YIN pitch detector, own hit detector | `aubio` has had no release since 2019 and no Mac build |
| Chords are compared with the chord expected | Open transcription of six strings in real time is not reliable. "Does this sound like G, or more like Em?" is |
| The player drags four corners onto the neck once | The place of every fret follows from them. The neck is then followed from frame to frame |
| Transcription is a separate process | Its packages install on first use, and its memory is given back when it ends |
| The built page is committed in `web/` | A Mac without Node can run the game |

## Listening

`frontend/src/audio/analyzer.ts`, plain TypeScript with no browser API, so the tests run exactly what the game runs.

- 48 kHz input is reduced to 24 kHz. A step runs every 5.3 ms.
- **Hits:** rise of the log spectrum between 70 and 2200 Hz over four steps, then the envelope is searched for the exact instant.
- **Metronome:** its click is a pure 4 kHz tone, above that range. The microphone may hear it without harm.
- **Pitch:** YIN over 43 ms, on the part after the pick attack. A note is known about 110 ms after the hit, but its time is the time of the hit.
- **Chords:** the strongest partials of the next 175 ms, compared with the partials the expected notes would have, with the same shape moved up or down the neck, and with the other chords of the exercise.
- **Octaves:** detectors slip by an octave. Before failing a note for that, the partials that only the right note has are checked.
- **Legato:** a change of pitch without a pick attack counts for hammer-ons, pull-offs and slides only.

Every threshold is in `DEFAULT_TUNING` (analyzer), `DEFAULT_WINDOWS` (grader) and the constants at the top of `judge.ts`.

## Watching

`frontend/src/vision/`. The player takes a photo and drags four corners onto the neck: nut and 12th fret, both edges. That gives a transform from neck to picture, and fret *n* lies at `2 * (1 - 2^(-n/12))` of the way to the 12th.

- `tracker.ts` keeps the photo and finds small patches of the fretboard again in every frame. Everything is compared with the photo, so errors do not add up, and the neck is found again after the player gets up and sits down.
- MediaPipe finds the hand in a crop around the neck, where it is bigger. The person's outline is only for the flames.
- The eyes are only looked for while they burn, late in a streak. A face detector finds the face, then looks again in a crop around it. A full face mesh was tried and loses a player who looks at the neck.
- All of it runs in a worker that skips frames when it is late. Sound never waits.
- When the neck is lost, the page says so and carries on with sound.

## Stage

`stage/gl.ts` draws the camera, the flames and the straightened magnifier on the graphics card. `stage/paint.ts` draws everything else on a canvas over it. Both read the `Session` (`game/session.ts`), which owns the transport and the grader. React only draws the panels around them.

## From sound to tab

`backend/grg/transcriber/`, in its own process and its own environment (`.venv-transcribe`), installed on first use.

`download` (yt-dlp, only the sound) → `audio` (ffmpeg) → `stems` (Demucs, optional) → `notes` (Basic Pitch's network, our own note forming) → `timing` (pulse) → `fingering` (cheapest path of the hand) → `build` (score, with `confidence` on every note).

- Only the video id is taken from the address, so nothing the player pastes reaches a command.
- An overtone and a second string an octave up look the same to the network. Octaves are kept only inside chords.
- Slow and fast count cannot be told apart by listening alone, so the editor has "half" and "double".

## Server

`backend/grg/app.py`. Listens on 127.0.0.1, and refuses requests whose `Host` or `Origin` is not this computer, so no web page can reach it. Saved tabs and jobs live in `workspace/`, which git ignores.

## Shared data

`shared/` is a copy. The site repository owns it: see `shared/README.md`. The score format is `shared/score.schema.json`.

## Testing without a guitar

`frontend/tests/support/render.ts` plays the exercises as sound: a plucked-string model, a crunchy small amp, a room with echoes, noise and a leaking metronome. The tests plant mistakes (wrong fret, wrong string, 150 ms late, missing, dead, extra) and each must come out with its own message, while a good take of every exercise must pass. A synthetic string is still not a real guitar, so the thresholds are starting values.
