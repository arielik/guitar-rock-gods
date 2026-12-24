/** Opens the guitar's input and turns it into listen events. */
import type { AnalyzerTuning, ListenEvent } from './analyzer';
import workletUrl from './capture.worklet.ts?worker&url';
import { unlockAudio } from './engine';

export type MicError = 'denied' | 'none' | 'busy';
export type ListenHandler = (e: ListenEvent) => void;

export class MicFailure extends Error {
  readonly kind: MicError;
  constructor(kind: MicError) {
    super(kind);
    this.kind = kind;
  }
}

class Microphone {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private worker: Worker | null = null;
  private loaded = false;
  private opening: Promise<void> | null = null;
  private readonly handlers = new Set<ListenHandler>();
  deviceId: string | null = null;
  label = '';

  get open(): boolean {
    return this.stream !== null;
  }

  subscribe(h: ListenHandler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }

  tune(tuning: Partial<AnalyzerTuning>): void {
    this.worker?.postMessage({ type: 'tune', tuning });
  }

  /** Safe to call again: it only reopens when the device changes. */
  async start(deviceId: string | null, tuning: Partial<AnalyzerTuning>): Promise<void> {
    if (this.opening) await this.opening.catch(() => undefined);
    if (this.stream?.active && this.deviceId === deviceId) {
      this.tune(tuning);
      return;
    }
    this.opening = this.connect(deviceId, tuning);
    try {
      await this.opening;
    } finally {
      this.opening = null;
    }
  }

  private async connect(deviceId: string | null, tuning: Partial<AnalyzerTuning>): Promise<void> {
    this.stop();
    const ctx = await unlockAudio();
    // Everything a phone call wants, a guitar does not: these filters eat long notes.
    const audio: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (!navigator.mediaDevices?.getUserMedia) throw new MicFailure('none');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio });
    } catch (e) {
      const name = (e as DOMException).name;
      // The saved device is gone: fall back to the default one.
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) return this.connect(null, tuning);
      throw new MicFailure(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'busy');
    }
    if (!this.loaded) {
      await ctx.audioWorklet.addModule(workletUrl);
      this.loaded = true;
    }
    this.stream = stream;
    this.deviceId = deviceId;
    this.label = stream.getAudioTracks()[0]?.label ?? '';
    stream.getAudioTracks()[0]?.addEventListener('ended', () => this.stop());
    this.source = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
    this.node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 0 });
    this.worker = new Worker(new URL('./listener.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<ListenEvent>) => {
      for (const h of this.handlers) h(e.data);
    };
    const { port1, port2 } = new MessageChannel();
    this.node.port.postMessage(port1, [port1]);
    this.worker.postMessage({ type: 'start', port: port2, sampleRate: ctx.sampleRate, tuning }, [port2]);
    this.source.connect(this.node);
  }

  stop(): void {
    this.source?.disconnect();
    this.node?.disconnect();
    this.worker?.terminate();
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.source = this.node = this.worker = this.stream = null;
  }
}

export const mic = new Microphone();

export async function listInputs(kind: 'audioinput' | 'videoinput'): Promise<{ id: string; label: string }[]> {
  const all = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
  return all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default').map((d) => ({ id: d.deviceId, label: d.label }));
}
