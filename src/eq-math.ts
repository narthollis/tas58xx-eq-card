import { CurveMode, EqBand, Tas58xxEqConfig } from './types';

export interface GainBounds {
  min: number;
  max: number;
  step: number;
}

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

export interface CurvePathOptions {
  bands: EqBand[];
  values: number[];
  width: number;
  height: number;
  min: number;
  max: number;
  curveMode: CurveMode;
  qFactor: number;
}

export function getGainBounds(
  config: Pick<Tas58xxEqConfig, 'min' | 'max' | 'step'>
): GainBounds {
  const rawMin = typeof config.min === 'number' && Number.isFinite(config.min) ? config.min : -15;
  const rawMax = typeof config.max === 'number' && Number.isFinite(config.max) ? config.max : 15;
  const rawStep = typeof config.step === 'number' && Number.isFinite(config.step) ? config.step : 0.5;

  let min = rawMin;
  let max = rawMax;
  if (min > max) {
    [min, max] = [max, min];
  } else if (min === max) {
    min = -15;
    max = 15;
  }

  const step = rawStep > 0 ? rawStep : 0.5;
  return { min, max, step };
}

function decimalPlaces(num: number): number {
  const str = num.toString().toLowerCase();
  if (str.includes('e-')) {
    const [base, exp] = str.split('e-');
    const frac = base.split('.')[1]?.length ?? 0;
    return frac + parseInt(exp, 10);
  }
  return str.split('.')[1]?.length ?? 0;
}

export function snapAndClampGain(rawDb: number, bounds: GainBounds): number {
  const { min, max, step } = bounds;
  const snapped = Math.round(rawDb / step) * step;
  const clamped = Math.max(min, Math.min(max, snapped));
  const decimals = Math.min(
    6,
    Math.max(decimalPlaces(step), decimalPlaces(min), decimalPlaces(max))
  );
  return Number(clamped.toFixed(decimals)) || 0;
}

export function computePeakingCoeffs(
  f0: number,
  gainDb: number,
  q: number,
  fs = 48000
): BiquadCoeffs | null {
  if (Math.abs(gainDb) < 0.01 || f0 <= 0 || f0 >= fs / 2) return null;

  const safeQ = Number.isFinite(q) && q > 0 ? q : 1.41;
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * safeQ);

  return {
    b0: 1 + alpha * A,
    b1: -2 * cosW0,
    b2: 1 - alpha * A,
    a0: 1 + alpha / A,
    a1: -2 * cosW0,
    a2: 1 - alpha / A,
  };
}

export function evalBiquadDb(
  f: number,
  coeffsList: BiquadCoeffs[],
  fs = 48000
): number {
  if (coeffsList.length === 0) return 0;

  const w = (2 * Math.PI * f) / fs;
  const cosW = Math.cos(w);
  const cos2W = Math.cos(2 * w);
  const sinW = Math.sin(w);
  const sin2W = Math.sin(2 * w);

  let totalDb = 0;
  for (const c of coeffsList) {
    const numRe = c.b0 + c.b1 * cosW + c.b2 * cos2W;
    const numIm = -(c.b1 * sinW + c.b2 * sin2W);
    const denRe = c.a0 + c.a1 * cosW + c.a2 * cos2W;
    const denIm = -(c.a1 * sinW + c.a2 * sin2W);

    const magSq = (numRe * numRe + numIm * numIm) / (denRe * denRe + denIm * denIm);
    totalDb += 10 * Math.log10(Math.max(magSq, 1e-12));
  }

  return totalDb;
}

export function buildCurvePath(options: CurvePathOptions): string {
  const { bands, values, width, height, min, max, curveMode, qFactor } = options;
  if (bands.length === 0) return '';
  const range = max - min || 1;

  if (curveMode === 'spline') {
    const coords = bands.map((_b, idx) => {
      const x = ((idx + 0.5) / bands.length) * width;
      const val = values[idx] ?? 0;
      const y = height - ((val - min) / range) * height;
      return { x, y };
    });
    let d = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const curr = coords[i];
      const next = coords[i + 1];
      const midX = ((curr.x + next.x) / 2).toFixed(1);
      d += ` C ${midX},${curr.y.toFixed(1)} ${midX},${next.y.toFixed(1)} ${next.x.toFixed(1)},${next.y.toFixed(1)}`;
    }
    return d;
  }

  const coeffsList: BiquadCoeffs[] = [];
  for (let i = 0; i < bands.length; i++) {
    const coeffs = computePeakingCoeffs(bands[i].freq, values[i] ?? 0, qFactor);
    if (coeffs) coeffsList.push(coeffs);
  }

  const points: string[] = [];

  if (bands.length === 1) {
    const f0 = Math.max(20, bands[0].freq);
    const fLow = Math.max(10, f0 / 4);
    const fHigh = Math.min(22000, f0 * 4);
    const logLow = Math.log10(fLow);
    const logHigh = Math.log10(Math.max(fLow + 1, fHigh));
    const samples = 40;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const freq = Math.pow(10, logLow + t * (logHigh - logLow));
      const totalDb = evalBiquadDb(freq, coeffsList);
      const x = t * width;
      const y = height - ((totalDb - min) / range) * height;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return `M ${points.join(' L ')}`;
  }

  const samplesPerSegment = Math.max(4, Math.ceil(120 / (bands.length - 1)));
  for (let seg = 0; seg < bands.length - 1; seg++) {
    const x0 = ((seg + 0.5) / bands.length) * width;
    const x1 = ((seg + 1.5) / bands.length) * width;
    const f0 = Math.max(1, bands[seg].freq);
    const f1 = Math.max(f0, bands[seg + 1].freq);
    const logF0 = Math.log10(f0);
    const logF1 = Math.log10(f1);

    const startStep = seg === 0 ? 0 : 1;
    for (let s = startStep; s <= samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const freq = Math.pow(10, logF0 + t * (logF1 - logF0));
      const totalDb = evalBiquadDb(freq, coeffsList);
      const x = x0 + t * (x1 - x0);
      const y = height - ((totalDb - min) / range) * height;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
  }

  return `M ${points.join(' L ')}`;
}
