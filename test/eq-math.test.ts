import { describe, expect, it } from 'vitest';
import {
  buildCurvePath,
  computePeakingCoeffs,
  evalBiquadDb,
  getGainBounds,
  snapAndClampGain,
} from '../src/eq-math';
import { EqBand } from '../src/types';

describe('getGainBounds', () => {
  it('returns defaults when bounds are omitted', () => {
    expect(getGainBounds({})).toEqual({ min: -15, max: 15, step: 0.5 });
  });

  it('swaps inverted min and max', () => {
    expect(getGainBounds({ min: 12, max: -12, step: 1 })).toEqual({
      min: -12,
      max: 12,
      step: 1,
    });
  });

  it('falls back when min equals max or step is non-positive', () => {
    expect(getGainBounds({ min: 5, max: 5, step: 0 })).toEqual({
      min: -15,
      max: 15,
      step: 0.5,
    });
    expect(getGainBounds({ min: -10, max: 10, step: -2 })).toEqual({
      min: -10,
      max: 10,
      step: 0.5,
    });
  });
});

describe('snapAndClampGain', () => {
  it('snaps cleanly without IEEE-754 floating-point tails on 0.1 steps', () => {
    const bounds = { min: -15, max: 15, step: 0.1 };
    expect(snapAndClampGain(1.44, bounds)).toBe(1.4);
    expect(snapAndClampGain(0.31, bounds)).toBe(0.3);
    expect(snapAndClampGain(-0.02, bounds)).toBe(0);
    expect(Object.is(snapAndClampGain(-0.02, bounds), -0)).toBe(false);
  });

  it('clamps to [min, max] even when range is not an exact multiple of step', () => {
    const bounds = { min: -1, max: 1, step: 1.5 };
    expect(snapAndClampGain(1, bounds)).toBe(1);
    expect(snapAndClampGain(-1, bounds)).toBe(-1);
  });
});

describe('biquad peaking filter math', () => {
  it('returns null for ~0 dB, non-positive freq, or freq >= Nyquist', () => {
    expect(computePeakingCoeffs(1000, 0, 1.41)).toBeNull();
    expect(computePeakingCoeffs(0, 6, 1.41)).toBeNull();
    expect(computePeakingCoeffs(24000, 6, 1.41, 48000)).toBeNull();
  });

  it('hits target gain at center frequency and decays toward 0 dB away from center', () => {
    const boost = computePeakingCoeffs(1000, 6, 1.41)!;
    expect(boost).not.toBeNull();
    expect(evalBiquadDb(1000, [boost])).toBeCloseTo(6, 2);
    expect(Math.abs(evalBiquadDb(25, [boost]))).toBeLessThan(0.1);
    expect(Math.abs(evalBiquadDb(16000, [boost]))).toBeLessThan(0.1);

    const cut = computePeakingCoeffs(1000, -6, 1.41)!;
    expect(evalBiquadDb(1000, [cut])).toBeCloseTo(-6, 2);
  });

  it('guards non-positive Q factor by falling back to 1.41', () => {
    const safe = computePeakingCoeffs(1000, 4, 0)!;
    const baseline = computePeakingCoeffs(1000, 4, 1.41)!;
    expect(safe).toEqual(baseline);
  });
});

describe('buildCurvePath', () => {
  it('returns empty string for empty bands', () => {
    expect(
      buildCurvePath({
        bands: [],
        values: [],
        width: 600,
        height: 120,
        min: -15,
        max: 15,
        curveMode: 'biquad',
        qFactor: 1.41,
      })
    ).toBe('');
  });

  it('aligns biquad peak with node column center for non-uniform custom bands', () => {
    const bands: EqBand[] = [
      { entity: 'number.b1', freq: 40, label: '40' },
      { entity: 'number.b2', freq: 1000, label: '1k' },
      { entity: 'number.b3', freq: 10000, label: '10k' },
    ];
    const path = buildCurvePath({
      bands,
      values: [0, 10, 0],
      width: 600,
      height: 120,
      min: -15,
      max: 15,
      curveMode: 'biquad',
      qFactor: 1.41,
    });

    const coords = path
      .replace(/^M /, '')
      .split(' L ')
      .map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return { x, y };
      });

    // Minimum Y is the highest dB boost; for 3 bands, middle node center is x = 300.
    const peakPoint = coords.reduce((best, pt) => (pt.y < best.y ? pt : best), coords[0]);
    expect(peakPoint.x).toBeCloseTo(300, 0);
    // +10 dB on [-15, 15] -> y = 120 - (25/30)*120 = 20
    expect(peakPoint.y).toBeCloseTo(20, 0);
  });

  it('renders cubic bezier segments in spline mode', () => {
    const bands: EqBand[] = [
      { entity: 'number.b1', freq: 100, label: '100' },
      { entity: 'number.b2', freq: 1000, label: '1k' },
    ];
    const path = buildCurvePath({
      bands,
      values: [0, 15],
      width: 400,
      height: 100,
      min: -15,
      max: 15,
      curveMode: 'spline',
      qFactor: 1.41,
    });
    expect(path).toContain('M 100.0,50.0');
    expect(path).toContain('C 200.0,50.0 200.0,0.0 300.0,0.0');
  });
});
