import { GuitarAnalyzer, type AnalyzerTuning } from './analyzer';

type Message = { type: 'start'; port: MessagePort; sampleRate: number; tuning: Partial<AnalyzerTuning> } | { type: 'tune'; tuning: Partial<AnalyzerTuning> };

let analyzer: GuitarAnalyzer | null = null;

self.onmessage = (e: MessageEvent<Message>) => {
  const m = e.data;
  if (m.type === 'start') {
    analyzer = new GuitarAnalyzer(m.sampleRate, (event) => self.postMessage(event), m.tuning);
    m.port.onmessage = (b: MessageEvent<{ time: number; samples: Float32Array }>) => analyzer?.push(b.data.samples, b.data.time);
  } else if (analyzer) Object.assign(analyzer.tuning, m.tuning);
};
