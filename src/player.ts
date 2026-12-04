/**
 * Plays a rendered WAV on a chosen output device through RtAudio (audify), which lives in a
 * player process of its own: the host process never loads the native addon, so another World
 * loading its own copy cannot collide with this one.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { PlaybackDevice, PlayerCommand, PlayerEndedEvent, PlayerReply, PlayerRequest } from './player-ipc.ts';

const CHILD_ENTRY = fileURLToPath(new URL('./player-child.ts', import.meta.url));
const DEVICES_TIMEOUT_MS = 5_000;
/** Reading and resampling a long WAV happens before the device accepts the stream. */
const PLAY_TIMEOUT_MS = 30_000;
/** The player process exits after this long without a command, so an idle World holds nothing. */
const IDLE_MS = 30_000;

/** Last device list the player process reported; configOptions is synchronous and reads this. */
let cachedDevices: PlaybackDevice[] = [];

export interface Playing { title: string; device: string; seconds: number; startedAtMs: number }

export interface AudioTransport {
  onEnded: (() => void) | null;
  request(request: PlayerRequest, timeoutMs: number): Promise<PlayerReply>;
  notify(request: PlayerRequest): void;
  dispose(): Promise<void>;
}

function childArgv(): string[] {
  return process.execArgv.some((arg) => /tsx/.test(arg)) ? [...process.execArgv] : ['--import', 'tsx'];
}

class ForkTransport implements AudioTransport {
  onEnded: (() => void) | null = null;
  private child: ChildProcess | null = null;
  private seq = 0;
  private readonly pending = new Map<number, { resolve: (reply: PlayerReply) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  private ensure(): ChildProcess {
    if (this.child?.connected) return this.child;
    const child = fork(CHILD_ENTRY, [], {
      execArgv: childArgv(),
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      windowsHide: true,
    });
    child.on('message', (message: PlayerReply | PlayerEndedEvent) => this.receive(message));
    child.on('exit', () => {
      this.fail(new Error('the audio process exited'));
      if (this.child === child) this.child = null;
    });
    child.on('error', (error) => this.fail(error));
    this.child = child;
    return child;
  }

  private receive(message: PlayerReply | PlayerEndedEvent): void {
    if (!message) return;
    if ('event' in message && message.event === 'ended') {
      this.onEnded?.();
      return;
    }
    const reply = message as PlayerReply;
    const pending = this.pending.get(reply.id);
    if (!pending) return;
    this.pending.delete(reply.id);
    clearTimeout(pending.timer);
    pending.resolve(reply);
  }

  private fail(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  request(request: PlayerRequest, timeoutMs: number): Promise<PlayerReply> {
    const child = this.ensure();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('the audio process did not answer'));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.send({ id, ...request } as PlayerCommand, (error) => {
          if (!error) return;
          const pending = this.pending.get(id);
          if (!pending) return;
          this.pending.delete(id);
          clearTimeout(pending.timer);
          pending.reject(error);
        });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  notify(request: PlayerRequest): void {
    try {
      this.child?.send({ id: ++this.seq, ...request } as PlayerCommand, () => { /* stop is best-effort */ });
    } catch {
      /* the process is already gone */
    }
  }

  async dispose(): Promise<void> {
    this.fail(new Error('the audio process was stopped'));
    const child = this.child;
    this.child = null;
    if (!child) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      child.once('exit', finish);
      try { child.kill(); } catch { finish(); }
      const timer = setTimeout(finish, 1_500);
      timer.unref?.();
    });
  }
}

export class Player {
  private transport: AudioTransport | null = null;
  private current: Playing | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly createTransport: () => AudioTransport = () => new ForkTransport()) {}

  /** What is sounding now, or null. */
  playing(): Playing | null {
    return this.current;
  }

  /** Refreshes the device list the settings dropdown reads. */
  async refreshDevices(): Promise<PlaybackDevice[]> {
    const reply = await this.ensureTransport().request({ cmd: 'devices' }, DEVICES_TIMEOUT_MS);
    if (!reply.ok) throw new Error(reply.error);
    if (!('devices' in reply)) throw new Error('the audio process returned no device list');
    cachedDevices = reply.devices;
    this.scheduleIdle();
    return cachedDevices;
  }

  /** Starts playback and resolves once the device has accepted the stream. */
  async play(title: string, file: string, deviceName: string, volume: number): Promise<Playing> {
    this.stop();
    const reply = await this.ensureTransport().request({ cmd: 'play', file, device: deviceName, volume }, PLAY_TIMEOUT_MS);
    if (!reply.ok) throw new Error(reply.error);
    if (!('seconds' in reply)) throw new Error('the audio process returned no playback length');
    const playing: Playing = { title, device: reply.device, seconds: reply.seconds, startedAtMs: Date.now() };
    this.current = playing;
    this.cancelIdle();
    return playing;
  }

  /** Stops what is playing; returns it, or null when nothing was. The player process is told without waiting. */
  stop(): Playing | null {
    const was = this.current;
    this.current = null;
    this.transport?.notify({ cmd: 'stop' });
    if (was) this.scheduleIdle();
    return was;
  }

  /** Stops playback and closes the player process. */
  async dispose(): Promise<void> {
    this.cancelIdle();
    this.current = null;
    const transport = this.transport;
    this.transport = null;
    await transport?.dispose();
  }

  private ensureTransport(): AudioTransport {
    if (!this.transport) {
      const transport = this.createTransport();
      transport.onEnded = () => {
        this.current = null;
        this.scheduleIdle();
      };
      this.transport = transport;
    }
    return this.transport;
  }

  private scheduleIdle(): void {
    this.cancelIdle();
    if (this.current) return;
    this.idle = setTimeout(() => {
      this.idle = null;
      const transport = this.transport;
      this.transport = null;
      void transport?.dispose();
    }, IDLE_MS);
    this.idle.unref?.();
  }

  private cancelIdle(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
  }
}

/** Output devices of this computer, as last reported by the player process. */
export function listPlaybackDevices(): PlaybackDevice[] {
  return cachedDevices;
}

/** The dropdown of `worlds.compose.playbackDevice`: the system default first, then each device by name. */
export function composeConfigOptions(kind: string, language: string): Array<{ value: string; label: string }> {
  if (kind !== 'compose-playback') return [];
  const zh = language.startsWith('zh');
  return [
    { value: '', label: zh ? '系统默认设备' : 'System default device' },
    ...cachedDevices.map((d) => ({ value: d.name, label: d.isDefault ? `${d.name}${zh ? ' · 默认' : ' · default'}` : d.name })),
  ];
}
