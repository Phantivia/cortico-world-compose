/**
 * The player process: loads RtAudio (audify) here, never in the host process, so a second copy
 * of the native addon in another World cannot collide with this one.
 */
import { createRequire } from 'node:module';
import { readWav, fit } from './player-wav.ts';
import type { PlaybackDevice, PlayerCommand, PlayerReply } from './player-ipc.ts';

interface RtAudioLike {
  openStream(out: { deviceId: number; nChannels: number; firstChannel: number }, input: null, format: number, sampleRate: number,
    frameSize: number, streamName: string, inputCallback: null, frameOutputCallback: null): void;
  closeStream(): void;
  start(): void;
  write(buf: Buffer): void;
  getDevices(): Array<{ id: number; name: string; outputChannels: number }>;
  getDefaultOutputDevice(): number;
  isStreamOpen(): boolean;
}
interface AudifyModule {
  RtAudio: new (api?: number) => RtAudioLike;
  RtAudioFormat: { RTAUDIO_SINT16: number };
  RtAudioApi: { WINDOWS_WASAPI: number };
}

const FRAME = 1024;
const AHEAD_SECONDS = 0.5;

function loadAudify(): AudifyModule | null {
  try {
    return createRequire(import.meta.url)('audify') as AudifyModule;
  } catch {
    return null;
  }
}

// On Windows RtAudio picks ASIO first when a vendor driver is installed; WASAPI lists the system's own devices.
const apiOf = (audify: AudifyModule): number | undefined => (process.platform === 'win32' ? audify.RtAudioApi.WINDOWS_WASAPI : undefined);

function listDevices(): PlaybackDevice[] {
  const audify = loadAudify();
  if (!audify) return [];
  try {
    const rt = new audify.RtAudio(apiOf(audify));
    const fallback = rt.getDefaultOutputDevice();
    return rt.getDevices().filter((d) => d.outputChannels > 0).map((d) => ({ name: d.name, isDefault: d.id === fallback }));
  } catch {
    return [];
  }
}

interface Playing {
  device: string;
  seconds: number;
  rt: RtAudioLike;
  timer: ReturnType<typeof setInterval>;
}

let current: Playing | null = null;

function send(message: PlayerReply | { event: 'ended' }): void {
  try { process.send?.(message); } catch { /* the host is gone */ }
}

function stopPlayback(): boolean {
  const was = current;
  current = null;
  if (!was) return false;
  clearInterval(was.timer);
  try { if (was.rt.isStreamOpen()) was.rt.closeStream(); } catch { /* the device is already gone */ }
  return true;
}

function play(file: string, deviceName: string, volume: number): { seconds: number; device: string } {
  const audify = loadAudify();
  if (!audify) throw new Error('the audio layer (audify) could not be loaded on this computer');
  const wav = readWav(file);
  const rt = new audify.RtAudio(apiOf(audify));
  const devices = rt.getDevices().filter((d) => d.outputChannels > 0);
  const device = (deviceName ? devices.find((d) => d.name === deviceName) : undefined) ?? devices.find((d) => d.id === rt.getDefaultOutputDevice()) ?? devices[0];
  if (!device) throw new Error('this computer reports no output device');
  if (deviceName && device.name !== deviceName) throw new Error(`output device "${deviceName}" is not present; present: ${devices.map((d) => d.name).join(', ')}`);
  const channels = Math.min(2, device.outputChannels);
  let rate = wav.rate;
  const open = (r: number) => rt.openStream({ deviceId: device.id, nChannels: channels, firstChannel: 0 }, null, audify.RtAudioFormat.RTAUDIO_SINT16, r, FRAME, 'cortico-compose', null, null);
  try { open(rate); } catch { rate = 48000; open(rate); }
  rt.start();
  const pcm = fit(wav, rate, channels, Math.min(1, Math.max(0, volume)));
  const total = pcm.length / channels;
  const startedAtMs = Date.now();
  let written = 0;
  const feed = () => {
    const due = Math.min(total, Math.ceil(((Date.now() - startedAtMs) / 1000 + AHEAD_SECONDS) * rate));
    try {
      while (written < due) {
        const frame = new Int16Array(FRAME * channels);
        frame.set(pcm.subarray(written * channels, Math.min(total, written + FRAME) * channels));
        rt.write(Buffer.from(frame.buffer));
        written += FRAME;
      }
    } catch {
      if (stopPlayback()) send({ event: 'ended' });
      return;
    }
    if (written >= total && Date.now() - startedAtMs > (total / rate + AHEAD_SECONDS) * 1000) {
      if (stopPlayback()) send({ event: 'ended' });
    }
  };
  current = { device: device.name, seconds: total / rate, rt, timer: setInterval(feed, 100) };
  feed();
  return { seconds: total / rate, device: device.name };
}

process.on('message', (message: PlayerCommand) => {
  if (!message || typeof message.id !== 'number') return;
  const id = message.id;
  try {
    if (message.cmd === 'devices') return send({ id, ok: true, devices: listDevices() });
    if (message.cmd === 'play') {
      stopPlayback();
      return send({ id, ok: true, ...play(message.file, message.device, message.volume) });
    }
    if (message.cmd === 'stop') return send({ id, ok: true, stopped: stopPlayback() });
    send({ id, ok: false, error: 'unknown command' });
  } catch (error) {
    send({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

// The host closes the channel when it exits or the World is stopped; never linger holding the device.
process.on('disconnect', () => {
  stopPlayback();
  process.exit(0);
});
