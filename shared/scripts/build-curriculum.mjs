// Writes curriculum.json: the one ordered lesson list both apps follow.
import { writeFileSync } from 'node:fs';
const t = (en, es) => ({ en, es });
const L = (id, title, goal, game, score, pass) => ({ id, title, goal, game, ...(score && { score, pass }) });
const easy = { accuracy: 0.7, speed: 0.6 }, mid = { accuracy: 0.8, speed: 0.7 }, full = { accuracy: 0.8, speed: 1 };
const stages = [
  { id: 'before-the-first-note', title: t('Before the first note', 'Antes de la primera nota'), lessons: [
    L('meet-the-guitar', t('Meet your guitar', 'Conocé tu guitarra'), t('Name every part and know what it does to the sound.', 'Nombrar cada parte y saber qué le hace al sonido.'), 'none'),
    L('sit-hold-pick', t('Sit, hold, pick', 'Sentate, agarrala, usá la púa'), t('Sit without tension and hold the pick so it does not fly away.', 'Sentarte sin tensión y agarrar la púa para que no se te escape.'), 'camera-check'),
    L('get-a-sound', t('Get a sound out of it', 'Hacela sonar'), t('Connect guitar, amp or headphones, and let the Mac hear you.', 'Conectar guitarra, equipo o auriculares, y que la Mac te escuche.'), 'audio-check'),
    L('tune-up', t('Tune up', 'Afiná'), t('Tune the six strings: E A D G B E.', 'Afinar las seis cuerdas: Mi La Re Sol Si Mi.'), 'tuner') ] },
  { id: 'first-sounds', title: t('First sounds', 'Primeros sonidos'), lessons: [
    L('open-strings', t('Six open strings', 'Las seis cuerdas al aire'), t('Hit the string you meant to hit.', 'Pegarle a la cuerda que querías.'), 'score', 'open-strings', easy),
    L('read-a-tab', t('Read a tab', 'Leé una tablatura'), t('Turn six lines and some numbers into sound.', 'Convertir seis líneas y unos números en sonido.'), 'score', 'string-finder', easy),
    L('count-and-rest', t('Count, play, rest', 'Contá, tocá, callá'), t('Keep a beat, and stop a string on purpose.', 'Mantener el pulso y frenar una cuerda a propósito.'), 'score', 'count-and-rest', easy) ] },
  { id: 'the-fretting-hand', title: t('The fretting hand wakes up', 'Se despierta la mano que pisa'), lessons: [
    L('first-frets', t('Your first fretted notes', 'Tus primeras notas pisadas'), t('Press just behind the fret and get a clean note.', 'Pisar justo detrás del traste y sacar una nota limpia.'), 'score', 'first-frets', easy),
    L('ode-to-joy', t('Your first song', 'Tu primera canción'), t('Play a melody people recognise.', 'Tocar una melodía que cualquiera reconoce.'), 'score', 'ode-to-joy', easy),
    L('alternate-picking', t('Down, up, down, up', 'Abajo, arriba, abajo, arriba'), t('Even eighth notes with alternate picking.', 'Corcheas parejas con púa alternada.'), 'score', 'open-string-alternate-picking', mid),
    L('spider', t('The spider', 'La arañita'), t('One finger per fret, without lifting the others too far.', 'Un dedo por traste, sin levantar tanto los demás.'), 'score', 'spider-1234', mid) ] },
  { id: 'rock', title: t('Rock', 'Rock'), lessons: [
    L('open-power-chords', t('One-finger rock', 'Rock con un dedo'), t('Two strings at once, everything else quiet.', 'Dos cuerdas juntas y todo lo demás callado.'), 'score', 'open-power-chords', mid),
    L('movable-power-chords', t('Power chords on the move', 'Quintas que se mueven'), t('Move one hand shape along the neck.', 'Mover una sola forma por todo el mástil.'), 'score', 'movable-power-chords', mid),
    L('palm-mute', t('Palm mute', 'Palm mute'), t('Mute with the edge of the picking hand.', 'Apagar las cuerdas con el canto de la mano de la púa.'), 'score', 'palm-mute-basics', mid),
    L('first-rock-riff', t('Your first rock riff', 'Tu primer riff de rock'), t('Join muted notes and power chords.', 'Unir notas apagadas y quintas.'), 'score', 'first-rock-riff', mid) ] },
  { id: 'chords', title: t('Open chords', 'Acordes abiertos'), lessons: [
    L('e-minor', t('Your first full chord', 'Tu primer acorde completo'), t('Six strings ringing, none of them buzzing.', 'Seis cuerdas sonando y ninguna trasteando.'), 'score', 'e-minor-chord', mid),
    L('four-chords', t('Four chords: Em, G, D, C', 'Cuatro acordes: Em, G, D, C'), t('Change chords without stopping the strumming hand.', 'Cambiar de acorde sin frenar la mano que rasguea.'), 'score', 'em-g-d-c', mid) ] },
  { id: 'lead-and-metal', title: t('Lead and metal', 'Punteo y metal'), lessons: [
    L('minor-pentatonic', t('The rock scale', 'La escala del rock'), t('Learn the box that most rock solos use.', 'Aprender la caja que usan casi todos los solos de rock.'), 'score', 'a-minor-pentatonic', mid),
    L('starter-lick', t('Your first lick', 'Tu primer lick'), t('Make the scale say something.', 'Hacer que la escala diga algo.'), 'score', 'a-minor-starter-lick', mid),
    L('metal-gallop', t('The metal gallop', 'La cabalgata metalera'), t('Down, down-up, even and tight.', 'Abajo, abajo-arriba, parejo y apretado.'), 'score', 'palm-muted-gallop', mid),
    L('first-stage-song', t('The final boss', 'El jefe final'), t('Play a whole song from start to finish.', 'Tocar una canción entera, de principio a fin.'), 'score', 'first-stage-song', full) ] },
];
writeFileSync(new URL('../curriculum.json', import.meta.url), JSON.stringify({ version: '1.0', stages }, null, 2) + '\n');
