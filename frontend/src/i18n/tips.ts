import type { Localized } from '../lib/score';

/** Short advice for each lesson, shown before playing. The full explanation lives on the site. */
export const tips: Record<string, Localized[]> = {
  'meet-the-guitar': [
    { en: 'Tap each part of the drawing on the site and say its name out loud.', es: 'Tocá cada parte del dibujo en la página y decí el nombre en voz alta.' },
    { en: 'Strings are counted from the thinnest (1) to the thickest (6).', es: 'Las cuerdas se cuentan desde la más fina (1) hasta la más gruesa (6).' },
  ],
  'sit-hold-pick': [
    { en: 'Sit up, shoulders loose. The guitar rests on your thigh, not on your arms.', es: 'Sentate derecho, con los hombros flojos. La guitarra se apoya en la pierna, no en los brazos.' },
    { en: 'Hold the pick between your thumb and the side of your index finger, with only the tip showing.', es: 'Agarrá la púa entre el pulgar y el costado del índice, con apenas la punta afuera.' },
    { en: 'Hold it as firmly as a key: it must not fly away, and it must not hurt.', es: 'Apretala como a una llave: que no se escape, pero que no duela.' },
  ],
  'get-a-sound': [
    { en: 'Turn the amp down before you plug in the cable. That way it does not bang.', es: 'Bajá el volumen del equipo antes de enchufar el cable. Así no pega un golpe.' },
    { en: 'Start with a clean sound. Distortion hides mistakes from you, and from me.', es: 'Empezá con sonido limpio. La distorsión esconde los errores, para vos y para mí.' },
  ],
  'tune-up': [
    { en: 'Tune every time you pick up the guitar. New strings slip a lot at first.', es: 'Afiná cada vez que agarres la guitarra. Las cuerdas nuevas se aflojan mucho al principio.' },
    { en: 'Turn the peg a little, then play again. Never turn it without listening.', es: 'Girá la clavija un poquito y volvé a tocar. Nunca la gires sin escuchar.' },
  ],
  'open-strings': [
    { en: '“Open” means that no finger presses the string.', es: '“Al aire” quiere decir que ningún dedo pisa la cuerda.' },
    { en: 'Move the pick down with your wrist, a short movement, and stop just after the string.', es: 'Llevá la púa hacia abajo con la muñeca, un movimiento corto, y frená apenas pasás la cuerda.' },
    { en: 'Look at the picking hand for now. Later you will find the strings without looking.', es: 'Por ahora mirá la mano de la púa. Más adelante vas a encontrar las cuerdas sin mirar.' },
  ],
  'read-a-tab': [
    { en: 'The top line of the tab is the thinnest string. It looks upside down, and everybody gets used to it.', es: 'La línea de arriba de la tablatura es la cuerda más fina. Parece al revés, y todo el mundo se acostumbra.' },
    { en: 'The number is the fret. 0 is the open string.', es: 'El número es el traste. El 0 es la cuerda al aire.' },
  ],
  'count-and-rest': [
    { en: 'Count out loud: one, two, three, four. The voice holds the beat for the hand.', es: 'Contá en voz alta: un, dos, tres, cuatro. La voz le sostiene el pulso a la mano.' },
    { en: 'To make a silence, rest your palm softly on the string.', es: 'Para hacer un silencio, apoyá la palma suavecito sobre la cuerda.' },
  ],
  'first-frets': [
    { en: 'Press just behind the metal fret, not on top of it and not in the middle.', es: 'Pisá justo detrás del fierrito del traste, ni encima ni en el medio.' },
    { en: 'Use the tip of the finger. Your thumb rests behind the neck.', es: 'Usá la yema, bien en la punta. El pulgar descansa atrás del mástil.' },
    { en: 'Sore fingertips are normal in the first weeks. Take breaks.', es: 'Que duelan las yemas es normal las primeras semanas. Hacé pausas.' },
  ],
  'ode-to-joy': [
    { en: 'You know this melody. Hum it before you play it.', es: 'Esta melodía la conocés. Tarareala antes de tocarla.' },
    { en: 'It only uses two strings and two fingers: 1 on fret 1, and 3 on fret 3.', es: 'Usa solo dos cuerdas y dos dedos: el 1 en el traste 1 y el 3 en el traste 3.' },
  ],
  'alternate-picking': [
    { en: 'Down on the beat, up on the “and”: one-and-two-and.', es: 'Abajo en el pulso, arriba en la “y”: un-y-dos-y.' },
    { en: 'Make the movement small. The pick barely leaves the string.', es: 'Hacé el movimiento chiquito. La púa apenas se aleja de la cuerda.' },
  ],
  spider: [
    { en: 'One finger per fret: index on 5, middle on 6, ring on 7, little on 8.', es: 'Un dedo por traste: índice en el 5, medio en el 6, anular en el 7, meñique en el 8.' },
    { en: 'Leave each finger down while you place the next one.', es: 'Dejá cada dedo apoyado mientras ponés el siguiente.' },
    { en: 'Slow and clean beats fast and messy.', es: 'Mejor lento y limpio que rápido y sucio.' },
  ],
  'open-power-chords': [
    { en: 'A power chord is only two notes. The other strings stay quiet.', es: 'Una quinta (power chord) son solo dos notas. Las demás cuerdas van calladas.' },
    { en: 'Hit both strings in one movement, as if they were one.', es: 'Dale a las dos cuerdas en un solo movimiento, como si fueran una.' },
  ],
  'movable-power-chords': [
    { en: 'Index and ring finger, two frets apart. The shape does not change when you move.', es: 'Índice y anular, a dos trastes de distancia. La forma no cambia cuando te movés.' },
    { en: 'Loosen the pressure to slide, and press again on arrival.', es: 'Aflojá la presión para deslizarte y volvé a apretar al llegar.' },
  ],
  'palm-mute': [
    { en: 'Rest the edge of your picking hand on the strings, right where they leave the bridge.', es: 'Apoyá el canto de la mano de la púa sobre las cuerdas, justo donde salen del puente.' },
    { en: 'Too far forward and the note dies. Too far back and it rings freely.', es: 'Muy adelante, la nota se muere. Muy atrás, suena libre.' },
  ],
  'first-rock-riff': [
    { en: 'Muted, muted, open: lift the palm only for the chords.', es: 'Apagada, apagada, abierta: levantá el canto de la mano solo para los acordes.' },
    { en: 'Learn it bar by bar, with waiting, before you play it in time.', es: 'Aprendelo de a un compás, con espera, antes de tocarlo a tiempo.' },
  ],
  'e-minor': [
    { en: 'Two fingers side by side on fret 2, strings 5 and 4. Everything else is open.', es: 'Dos dedos juntos en el traste 2, en las cuerdas 5 y 4. Todo lo demás va al aire.' },
    { en: 'Play string by string first. If one is dead, a finger is touching it.', es: 'Primero tocá cuerda por cuerda. Si una no suena, la está tocando algún dedo.' },
  ],
  'four-chords': [
    { en: 'Practise only the change: from one chord to the next, without strumming.', es: 'Practicá solo el cambio: de un acorde al otro, sin rasguear.' },
    { en: 'The strumming hand never stops, even if a chord comes out badly.', es: 'La mano que rasguea no frena nunca, aunque un acorde salga mal.' },
  ],
  'minor-pentatonic': [
    { en: 'The hand stays between frets 5 and 8. Index on 5, ring on 7, little on 8.', es: 'La mano se queda entre los trastes 5 y 8. Índice en el 5, anular en el 7, meñique en el 8.' },
    { en: 'Say the string you are on. The shape is what you are memorising.', es: 'Decí en qué cuerda estás. Lo que te estás aprendiendo es la forma.' },
  ],
  'starter-lick': [
    { en: 'h is a hammer-on: the finger strikes the string and it sounds without the pick.', es: 'La h es un hammer-on: el dedo cae sobre la cuerda y suena sin la púa.' },
    { en: 'p is a pull-off: the finger leaves the string with a small pluck.', es: 'La p es un pull-off: el dedo suelta la cuerda con un tironcito.' },
    { en: '~~ is vibrato: rock the note gently so that it sings.', es: '~~ es vibrato: mové apenas la nota para que cante.' },
  ],
  'metal-gallop': [
    { en: 'One long and two short: “ta, ta-ka, ta, ta-ka”.', es: 'Una larga y dos cortas: “ta, ta-ka, ta, ta-ka”.' },
    { en: 'Start at 50%. A gallop is only heavy when it is even.', es: 'Empezá al 50%. La cabalgata solo pesa cuando es pareja.' },
  ],
  'first-stage-song': [
    { en: 'It has everything you learned: riff, chords, gallop and solo.', es: 'Tiene todo lo que aprendiste: riff, acordes, cabalgata y solo.' },
    { en: 'Loop the parts one at a time, then play it whole.', es: 'Repetí las partes de a una y después tocala entera.' },
  ],
};
