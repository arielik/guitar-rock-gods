/**
 * Runs inside the page, before the app. It stands in for the guitar, the cable and the microphone:
 * getUserMedia returns what the robot plays, so the whole app is tested with the real listening code.
 * It learns when the music starts by watching the app schedule its metronome clicks.
 */
import { CLICK_HZ } from '../../src/audio/analyzer';
import { pluck } from '../../src/audio/string-model';

interface Hit {
  time: number;
  hz: number;
  seconds: number;
}

const clicks: number[] = [];
let context: AudioContext | null = null;
let line: MediaStreamAudioDestinationNode | null = null;

const remember = (c: AudioContext) => {
  context = c;
  line = new MediaStreamAudioDestinationNode(c);
};

const RealContext = window.AudioContext;
window.AudioContext = class extends RealContext {
  constructor(options?: AudioContextOptions) {
    super(options);
    remember(this);
  }
};

const start = OscillatorNode.prototype.start;
OscillatorNode.prototype.start = function (when = 0) {
  if (Math.abs(this.frequency.value - CLICK_HZ) < 1) clicks.push(when);
  start.call(this, when);
};

const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia = async (c) => {
  if (!c?.audio || !line) return real(c);
  // Each caller gets its own copy, because the app stops the track when it is done.
  return new MediaStream(line.stream.getAudioTracks().map((t) => t.clone()));
};

function play(hits: Hit[]): void {
  if (!context || !line) throw new Error('the app has not started its sound yet');
  for (const h of hits) {
    const data = pluck({ hz: h.hz, seconds: h.seconds, sampleRate: context.sampleRate, gain: 0.32 });
    const buffer = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: context.sampleRate });
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const source = new AudioBufferSourceNode(context, { buffer });
    const env = new GainNode(context, { gain: 1 });
    env.gain.setValueAtTime(1, h.time + h.seconds - 0.03);
    env.gain.linearRampToValueAtTime(0, h.time + h.seconds);
    source.connect(env).connect(line);
    source.start(h.time);
    source.stop(h.time + h.seconds + 0.01);
  }
}

const robot = { play, clicks, now: () => context?.currentTime ?? 0, delay: () => (context ? (context.outputLatency || 0) + (context.baseLatency || 0) : 0) };
export type Robot = typeof robot;
(window as unknown as { robot: Robot }).robot = robot;
