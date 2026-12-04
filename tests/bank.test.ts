import { describe, expect, it } from 'vitest';
import { bankPresets, bankSummary } from '../src/bank.ts';

const presets = [
  { name: 'Grand Piano', program: 0, bankMSB: 0, isGMGSDrum: false },
  { name: 'Grand Piano Bright', program: 0, bankMSB: 8, isGMGSDrum: false },
  { name: 'Strings Slow', program: 48, bankMSB: 17, isGMGSDrum: false },
  { name: 'TR-808', program: 25, bankMSB: 0, isGMGSDrum: true },
  { name: 'Brush', program: 40, bankMSB: 0, isGMGSDrum: true },
];

describe('bank presets', () => {
  it('prints the exact field to write for each preset', () => {
    expect(bankPresets(presets, {}).rows.map((row) => row.write))
      .toEqual(['gm 0', 'gm 0 bank 8', 'gm 48 bank 17', 'drum kit 25', 'drum kit 40']);
  });

  it('filters by query, program and bank', () => {
    expect(bankPresets(presets, { query: 'bright' }).rows.map((row) => row.name)).toEqual(['Grand Piano Bright']);
    expect(bankPresets(presets, { program: 0 }).rows).toHaveLength(2);
    expect(bankPresets(presets, { bank: 17 }).rows.map((row) => row.name)).toEqual(['Strings Slow']);
    expect(bankPresets([], {}).total).toBe(0);
  });

  it('caps the rows but reports how many matched', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: `p${i}`, program: i, bankMSB: 0 }));
    const result = bankPresets(many, {}, 20);
    expect(result.rows).toHaveLength(20);
    expect(result.total).toBe(30);
  });

  it('summarises presets per bank and counts the drum kits', () => {
    expect(bankSummary(presets)).toEqual({ total: 5, drums: 2, banks: [[0, 3], [8, 1], [17, 1]] });
  });
});
