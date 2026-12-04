/** Messages between the World and the player process. */

export interface PlaybackDevice { name: string; isDefault: boolean }

export type PlayerRequest =
  | { cmd: 'devices' }
  | { cmd: 'play'; file: string; device: string; volume: number }
  | { cmd: 'stop' };

export type PlayerCommand =
  | { id: number; cmd: 'devices' }
  | { id: number; cmd: 'play'; file: string; device: string; volume: number }
  | { id: number; cmd: 'stop' };

export type PlayerReply =
  | { id: number; ok: true; devices: PlaybackDevice[] }
  | { id: number; ok: true; seconds: number; device: string }
  | { id: number; ok: true; stopped: boolean }
  | { id: number; ok: false; error: string };

/** The player process reports that playback ended on its own. */
export interface PlayerEndedEvent { event: 'ended' }
