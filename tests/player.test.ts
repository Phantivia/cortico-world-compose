import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fit, readWav } from '../src/player-wav.ts';
import { Player, composeConfigOptions, listPlaybackDevices, type AudioTransport } from '../src/player.ts';
import type { PlayerReply, PlayerRequest } from '../src/player-ipc.ts';

function wav(samples: number[], rate = 44100, channels = 2): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => data.writeInt16LE(value, i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function tempWav(samples: number[], rate = 44100, channels = 2): string {
  const dir = mkdtempSync(join(tmpdir(), 'compose-player-'));
  const file = join(dir, 'a.wav');
  writeFileSync(file, wav(samples, rate, channels));
  return file;
}

class FakeTransport implements AudioTransport {
  onEnded: (() => void) | null = null;
  readonly requests: PlayerRequest[] = [];
  disposed = false;
  constructor(private readonly reply: (request: PlayerRequest) => PlayerReply) {}
  async request(request: PlayerRequest): Promise<PlayerReply> {
    this.requests.push(request);
    return this.reply(request);
  }
  notify(request: PlayerRequest): void {
    this.requests.push(request);
  }
  async dispose(): Promise<void> {
    this.disposed = true;
  }
}

const ok = (reply: Record<string, unknown>): PlayerReply => ({ id: 1, ok: true, ...reply }) as PlayerReply;

describe('WAV handling', () => {
  it('reads rate, channels and samples', () => {
    const parsed = readWav(tempWav([1000, -1000, 2000, -2000], 22050, 2));
    expect(parsed.rate).toBe(22050);
    expect(parsed.channels).toBe(2);
    expect(Array.from(parsed.samples)).toEqual([1000, -1000, 2000, -2000]);
  });

  it('scales by volume and downmixes to mono', () => {
    const parsed = readWav(tempWav([1000, -1000, 2000, -2000]));
    expect(Array.from(fit(parsed, 44100, 2, 0.5))).toEqual([500, -500, 1000, -1000]);
    expect(Array.from(fit(parsed, 44100, 1, 1))).toEqual([0, 0]);
  });
});

describe('Player over a transport', () => {
  it('caches the device list the settings dropdown reads', async () => {
    const transport = new FakeTransport(() => ok({ devices: [{ name: 'Speakers', isDefault: true }] }));
    const player = new Player(() => transport);
    await player.refreshDevices();
    expect(listPlaybackDevices()).toEqual([{ name: 'Speakers', isDefault: true }]);
    const options = composeConfigOptions('compose-playback', 'zh');
    expect(options[0].value).toBe('');
    expect(options.some((option) => option.value === 'Speakers' && option.label.includes('默认'))).toBe(true);
  });

  it('starts playback and stop returns what was playing', async () => {
    const transport = new FakeTransport((request) => request.cmd === 'play' ? ok({ seconds: 12, device: 'Speakers' }) : ok({ stopped: true }));
    const player = new Player(() => transport);
    const playing = await player.play('T', tempWav([0, 0]), 'Speakers', 1);
    expect(playing).toMatchObject({ title: 'T', device: 'Speakers', seconds: 12 });
    expect(player.playing()).toMatchObject({ title: 'T' });
    expect(player.stop()).toMatchObject({ title: 'T' });
    expect(player.playing()).toBeNull();
    expect(transport.requests.at(-1)).toEqual({ cmd: 'stop' });
  });

  it('reports a failed play and leaves nothing playing', async () => {
    const transport = new FakeTransport(() => ({ id: 1, ok: false, error: 'no output device' }));
    const player = new Player(() => transport);
    await expect(player.play('T', 'missing.wav', '', 1)).rejects.toThrow('no output device');
    expect(player.playing()).toBeNull();
  });

  it('clears the playing snapshot when the player process reports the end', async () => {
    const transport = new FakeTransport(() => ok({ seconds: 1, device: 'Speakers' }));
    const player = new Player(() => transport);
    await player.play('T', tempWav([0, 0]), '', 1);
    transport.onEnded?.();
    expect(player.playing()).toBeNull();
  });
});
