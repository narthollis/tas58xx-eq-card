import { describe, expect, it } from 'vitest';
import {
  discoverBandsByPrefix,
  extractPrefix,
  formatFreqLabel,
  isLikelyEqEntity,
} from '../src/eq-discovery';

describe('formatFreqLabel', () => {
  it('formats Hz and kHz labels cleanly', () => {
    expect(formatFreqLabel(25)).toBe('25');
    expect(formatFreqLabel(630)).toBe('630');
    expect(formatFreqLabel(1000)).toBe('1k');
    expect(formatFreqLabel(1600)).toBe('1.6k');
    expect(formatFreqLabel(1250)).toBe('1.25k');
    expect(formatFreqLabel(16000)).toBe('16k');
  });
});

describe('extractPrefix', () => {
  it('strips integer and decimal kHz/Hz suffixes', () => {
    expect(extractPrefix('number.louder_eq_gain_25hz')).toBe('number.louder_eq_gain_');
    expect(extractPrefix('number.louder_eq_gain_1khz')).toBe('number.louder_eq_gain_');
    expect(extractPrefix('number.louder_eq_gain_1_6khz')).toBe('number.louder_eq_gain_');
  });
});

describe('isLikelyEqEntity', () => {
  it('matches EQ and frequency-suffixed entities while filtering unrelated numbers', () => {
    expect(isLikelyEqEntity('number.louder_eq_gain_25hz')).toBe(true);
    expect(isLikelyEqEntity('number.amp_bass_1_6khz')).toBe(true);
    expect(isLikelyEqEntity('number.speaker_equalizer')).toBe(true);
    expect(isLikelyEqEntity('number.speaker_volume')).toBe(false);
    expect(isLikelyEqEntity('number.speaker_volume_2')).toBe(false);
    expect(isLikelyEqEntity('number.sequence')).toBe(false);
  });
});

describe('discoverBandsByPrefix', () => {
  it('discovers, parses, and sorts standard and underscore-decimal frequencies', () => {
    const entities = [
      'number.room2_eq_gain_16khz',
      'number.room2_eq_gain_25hz',
      'number.room2_eq_gain_1_6khz',
      'number.room2_eq_gain_1000hz',
      'number.other_device_volume',
    ];

    expect(discoverBandsByPrefix(entities, 'number.room2_eq_gain_')).toEqual([
      { entity: 'number.room2_eq_gain_25hz', freq: 25, label: '25' },
      { entity: 'number.room2_eq_gain_1000hz', freq: 1000, label: '1k' },
      { entity: 'number.room2_eq_gain_1_6khz', freq: 1600, label: '1.6k' },
      { entity: 'number.room2_eq_gain_16khz', freq: 16000, label: '16k' },
    ]);
  });

  it('returns empty array when prefix is empty', () => {
    expect(discoverBandsByPrefix(['number.louder_eq_gain_25hz'], '')).toEqual([]);
  });

  it('ignores prefix matches whose suffix is not a frequency', () => {
    const entities = [
      'number.room2_eq_gain_25hz',
      'number.room2_eq_gain_enabled',
      'number.room2_eq_gain_',
      'number.room2_eq_gain_master',
    ];

    expect(discoverBandsByPrefix(entities, 'number.room2_eq_gain_')).toEqual([
      { entity: 'number.room2_eq_gain_25hz', freq: 25, label: '25' },
    ]);
  });
});
