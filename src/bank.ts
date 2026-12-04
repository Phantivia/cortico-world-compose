/** The presets an installed SoundFont actually holds, shaped for the catalog tool. */
import { plainName } from './instruments.ts';

export interface BankPresetLike {
  name?: string | null;
  program: number;
  bankMSB?: number | null;
  isGMGSDrum?: boolean;
}

export interface BankPresetRow {
  name: string;
  program: number;
  bank: number;
  drums: boolean;
  /** The exact field to write: a part instrument, or the drum kit. */
  write: string;
}

export interface BankFilter { query?: string; program?: number; bank?: number }

export function bankPresets(presets: readonly BankPresetLike[], filter: BankFilter, limit = 20): { rows: BankPresetRow[]; total: number } {
  const query = filter.query === undefined ? '' : plainName(filter.query);
  const matched: BankPresetRow[] = [];
  for (const preset of presets) {
    const bank = preset.bankMSB ?? 0;
    const drums = preset.isGMGSDrum === true;
    if (filter.program !== undefined && preset.program !== filter.program) continue;
    if (filter.bank !== undefined && bank !== filter.bank) continue;
    const name = String(preset.name ?? `program ${preset.program}`);
    if (query !== '' && !plainName(name).includes(query)) continue;
    matched.push({
      name,
      program: preset.program,
      bank,
      drums,
      write: drums ? `drum kit ${preset.program}` : bank === 0 ? `gm ${preset.program}` : `gm ${preset.program} bank ${bank}`,
    });
  }
  return { rows: matched.slice(0, limit), total: matched.length };
}

/** Preset counts per bank, and how many of them are drum kits. */
export function bankSummary(presets: readonly BankPresetLike[]): { total: number; drums: number; banks: Array<[number, number]> } {
  const banks = new Map<number, number>();
  let drums = 0;
  for (const preset of presets) {
    const bank = preset.bankMSB ?? 0;
    banks.set(bank, (banks.get(bank) ?? 0) + 1);
    if (preset.isGMGSDrum === true) drums++;
  }
  return { total: presets.length, drums, banks: [...banks.entries()].sort((a, b) => a[0] - b[0]) };
}
