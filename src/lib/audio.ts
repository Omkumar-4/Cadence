import type { ChimeTone } from '../types/scheduler';

let sharedAudioCtx: AudioContext | null = null;

function getChimeContext(): AudioContext {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioContext();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

/** Synthesize crisp studio notification chimes with zero external audio assets. */
export function playChime(tone: ChimeTone = 'glass'): void {
  try {
    const ctx = getChimeContext();
    const now = ctx.currentTime;

    const createPartial = (
      freq: number,
      startOffset: number,
      duration: number,
      peakGain: number,
      type: OscillatorType = 'sine'
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
    };

    if (tone === 'glass') {
      createPartial(880, 0, 0.55, 0.14, 'sine');
      createPartial(1318.5, 0.11, 0.7, 0.11, 'sine');
      createPartial(1760, 0.11, 0.45, 0.04, 'triangle');
    } else if (tone === 'bell') {
      createPartial(523.25, 0, 1.0, 0.16, 'sine');
      createPartial(1046.5, 0, 0.7, 0.07, 'sine');
      createPartial(659.25, 0.16, 0.9, 0.1, 'sine');
    } else {
      createPartial(440, 0, 0.28, 0.13, 'triangle');
      createPartial(554.37, 0.14, 0.3, 0.12, 'triangle');
      createPartial(659.25, 0.28, 0.45, 0.14, 'sine');
    }
  } catch (err) {
    console.warn('Chime playback unavailable:', err);
  }
}

/** Encode Float32 PCM audio buffer into base64 Int16 little-endian PCM. */
export function float32ToBase64Pcm16(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Decode base64 Int16 little-endian PCM into Float32 samples for AudioContext playback. */
export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(Math.floor(len / 2));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return samples;
}

/** Compute normalized RMS amplitude (0..1) for real-time audio waveform metering. */
export function computeRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 3.5);
}

/** Convert a Blob (e.g. recorded MediaRecorder webm) into raw base64 string. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** Request browser Notification permission safely. */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showBrowserNotification(title: string, body: string, tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: tag || title,
      silent: false,
    });
  } catch (err) {
    console.warn('Browser notification failed:', err);
  }
}
