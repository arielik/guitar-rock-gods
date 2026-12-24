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

## Shared data

`shared/` is a copy. The site repository owns it: see `shared/README.md`. The score format is `shared/score.schema.json`.

## Testing without a guitar

`frontend/tests/support/render.ts` plays the exercises as sound: a plucked-string model, a crunchy small amp, a room with echoes, noise and a leaking metronome. The tests plant mistakes (wrong fret, wrong string, 150 ms late, missing, dead, extra) and each must come out with its own message, while a good take of every exercise must pass. A synthetic string is still not a real guitar, so the thresholds are starting values.
