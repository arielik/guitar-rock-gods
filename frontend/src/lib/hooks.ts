import { useEffect, useReducer, useRef, useState } from 'react';
import type { ListenEvent } from '../audio/analyzer';
import { listInputs, mic, MicFailure } from '../audio/mic';
import type { Key } from '../i18n';
import { camera } from '../vision/camera';
import { settings } from './store';

/** Draws again at a steady pace, for screens that show live numbers. */
export function useTick(ms: number, on = true): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [ms, on]);
}

/** Hears every listen event while the component is on screen. */
export function useListen(handler: (e: ListenEvent) => void): void {
  const last = useRef(handler);
  useEffect(() => {
    last.current = handler;
  });
  useEffect(() => mic.subscribe((e) => last.current(e)), []);
}

export interface Input {
  on: boolean;
  error: Key | null;
  devices: { id: string; label: string }[];
  start: (deviceId?: string | null) => Promise<boolean>;
}

/** The microphone or audio adapter. Closed again when the screen closes. */
export function useMic(): Input {
  const [on, setOn] = useState(mic.open);
  const [error, setError] = useState<Key | null>(null);
  const [devices, setDevices] = useState<Input['devices']>([]);
  useEffect(() => () => mic.stop(), []);
  const start = async (deviceId: string | null = settings.get().micId) => {
    setError(null);
    try {
      await mic.start(deviceId, { gate: settings.get().gate });
      settings.set({ micId: mic.deviceId });
      setOn(true);
      setDevices(await listInputs('audioinput'));
      return true;
    } catch (e) {
      const kind = e instanceof MicFailure ? e.kind : 'busy';
      setOn(false);
      setError(kind === 'denied' ? 'error.micDenied' : kind === 'none' ? 'error.micNone' : 'error.micBusy');
      return false;
    }
  };
  return { on, error, devices, start };
}

export const cameraErrorKey = (e: unknown): Key => {
  const kind = (e as Error).message;
  return kind === 'denied' ? 'error.cameraDenied' : kind === 'none' ? 'error.cameraNone' : 'error.cameraBusy';
};

export function useCameraStatus(): typeof camera.status {
  const [status, set] = useState(camera.status);
  useEffect(() => {
    const l = () => set(camera.status);
    camera.listeners.add(l);
    return () => {
      camera.listeners.delete(l);
    };
  }, []);
  return status;
}
