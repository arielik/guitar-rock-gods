# Guitar Rock Gods

**[English below](#english)**

Tu profe de guitarra eléctrica. Corre en tu compu, te escucha, te mira la mano y te dice qué corregir. Acompaña a [My Guitar Learning Curve](https://arielik.github.io/my-guitar-learning-curve/), donde está la explicación de cada lección.

## Instalar en una Mac

Abrí **Terminal** (Cmd + Espacio, escribí `Terminal`, Enter), pegá esto y apretá Enter:

```sh
cd ~ && curl -fsSL https://github.com/arielik/guitar-rock-gods/archive/refs/heads/main.tar.gz | tar xz && cd guitar-rock-gods-main && ./setup.sh
```

Para jugar, ahora y cada vez:

```sh
cd ~/guitar-rock-gods-main && ./start.sh
```

Se abre solo en el navegador, en http://localhost:8000. Usá Chrome si lo tenés. Para cerrar, `Ctrl + C` en la Terminal.

Para actualizar, pegá de nuevo la línea de instalar. Tu progreso y tus tablaturas no se borran.

En Windows: bajá el [ZIP](https://github.com/arielik/guitar-rock-gods/archive/refs/heads/main.zip), descomprimilo, y abrí `setup.bat` y después `start.bat`.

## La primera vez

1. **Sonido.** Entrá a *Sonido* y seguí los tres pasos. Con el micrófono de la Mac alcanza: poné el equipo a un metro, en un sonido limpio.
2. **Afinador.** Siempre antes de tocar.
3. **Una lección.** Mirá la demo, practicala con espera y después tocala a tiempo.
4. **Cámara**, si querés. Sacás una foto con la guitarra puesta y marcás cuatro puntos del mástil.

Si la Mac no te escucha: *Ajustes del Sistema > Privacidad y seguridad > Micrófono*. Si el sonido llega cortado, en la barra de menú elegí *Modo de micrófono > Estándar*.

**Con cable, sin micrófono.** La salida PHONES/REC del BOSS Katana-Mini X sirve, pero necesitás un adaptador de audio USB con entrada de línea y un cable estéreo de 3,5 mm. Con el cable puesto, el parlante del equipo se calla. El USB-C del equipo solo carga: no lleva sonido.

## Qué hace

- **Escucha** notas y acordes, y sabe si llegaste antes o después.
- **Espera** a que suene la nota correcta, o te evalúa a tiempo a la velocidad que elijas.
- **Mira** la mano que pisa para explicarte el error. La cámara nunca te marca una nota mal.
- **Prende fuego** cuando venís bien. Si mantenés la racha, te arden los ojos y saltan chispas. Y te deja ver la repetición.
- **Pasa de YouTube a tablatura**: un borrador que corregís en el editor y exportás a la página, a texto o a MIDI. Con una guitarra sola y limpia anda bien. Con una banda completa hay que corregir bastante.

El sonido y la imagen no salen de tu compu.

---

## English

Your electric guitar tutor. It runs on your computer, listens to you, watches your fretting hand and tells you what to fix. It goes with [My Guitar Learning Curve](https://arielik.github.io/my-guitar-learning-curve/), which explains every lesson.

### Install on a Mac

Open **Terminal** (Cmd + Space, type `Terminal`, Enter), paste this and press Enter:

```sh
cd ~ && curl -fsSL https://github.com/arielik/guitar-rock-gods/archive/refs/heads/main.tar.gz | tar xz && cd guitar-rock-gods-main && ./setup.sh
```

To play, now and every time:

```sh
cd ~/guitar-rock-gods-main && ./start.sh
```

It opens in the browser by itself, at http://localhost:8000. Use Chrome if you have it. To stop it, press `Ctrl + C` in Terminal.

To update, paste the install line again. Your progress and your tabs stay.

On Windows: download the [ZIP](https://github.com/arielik/guitar-rock-gods/archive/refs/heads/main.zip), unpack it, and open `setup.bat`, then `start.bat`.

### The first time

1. **Sound.** Open *Sound* and follow the three steps. The Mac's microphone is enough: put the amp a metre away, on a clean sound.
2. **Tuner.** Always before playing.
3. **A lesson.** Watch the demo, practise with waiting, then play it in time.
4. **Camera**, if you like. You take a photo holding the guitar and mark four points on the neck.

If the Mac cannot hear you: *System Settings > Privacy & Security > Microphone*. If the sound arrives chopped up, choose *Mic Mode > Standard* in the menu bar.

**With a cable, no microphone.** The PHONES/REC output of the BOSS Katana-Mini X works, but you need a USB audio adapter with a line input and a 3.5 mm stereo cable. With the cable in, the amp's speaker goes silent. The amp's USB-C only charges: it carries no sound.

### What it does

- **Listens** to notes and chords, and knows whether you were early or late.
- **Waits** until the right note sounds, or grades you in time at the speed you choose.
- **Watches** your fretting hand to explain a mistake. The camera never marks a note wrong.
- **Catches fire** when you are on a streak. Keep it up and your eyes burn and sparks fly. It also shows you the replay.
- **Turns YouTube into tab**: a draft that you correct in the editor and export to the site, to text or to MIDI. One clean guitar works well. A full band needs plenty of correcting.

Sound and pictures never leave your computer.

### For developers

[ARCHITECTURE.md](ARCHITECTURE.md) explains the parts and the decisions. [PLAN.md](PLAN.md) says what is done.

```sh
uv sync && uv run --extra transcribe pytest       # program
cd frontend && npm ci && npm run build            # types, tests and the page in web/
npm run dev                                       # page with live reload, beside ./start.sh
npm run e2e                                       # a robot plays the real thing (needs Playwright)
```

`web/` is the built page and is committed, so a player needs no Node. Run `npm run build` before committing a change to `frontend/`. `shared/` is a copy that belongs to the site's repository: never edit it here. Other people's work is listed in [NOTICE.md](NOTICE.md).
