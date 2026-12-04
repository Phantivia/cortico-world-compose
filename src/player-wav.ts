/**
 * WAV reading and device-format conversion, shared by the player process.
 * Pure: it touches no audio device, so tests exercise it directly.
 */
import { readFileSync } from 'node:fs';

export interface Wav { rate: number; channels: number; samples: Int16Array }

export function readWav(file: string): Wav {
  const bytes = readFileSync(file);
  let at = 12, rate = 44100, channels = 2;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString('ascii', at, at + 4), size = bytes.readUInt32LE(at + 4);
    if (id === 'fmt ') { channels = bytes.readUInt16LE(at + 10); rate = bytes.readUInt32LE(at + 12); }
    if (id === 'data') {
      const n = Math.floor(Math.min(size, bytes.length - at - 8) / 2);
      const samples = new Int16Array(n);
      for (let i = 0; i < n; i++) samples[i] = bytes.readInt16LE(at + 8 + i * 2);
      return { rate, channels, samples };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`${file} holds no audio data`);
}

/** Interleaved stereo at `rate` → interleaved `channels` at `target`, scaled by `volume`. */
export function fit(wav: Wav, target: number, channels: number, volume: number): Int16Array {
  const frames = wav.samples.length / wav.channels;
  const outFrames = Math.round(frames * target / wav.rate);
  const out = new Int16Array(outFrames * channels);
  for (let i = 0; i < outFrames; i++) {
    const x = i * wav.rate / target, a = Math.min(frames - 1, Math.floor(x)), b = Math.min(frames - 1, a + 1), t = x - a;
    const at = (frame: number, ch: number) => wav.samples[frame * wav.channels + Math.min(ch, wav.channels - 1)];
    const l = (at(a, 0) * (1 - t) + at(b, 0) * t) * volume, r = (at(a, 1) * (1 - t) + at(b, 1) * t) * volume;
    if (channels === 1) out[i] = Math.round((l + r) / 2);
    else { out[i * channels] = Math.round(l); out[i * channels + 1] = Math.round(r); }
  }
  return out;
}
