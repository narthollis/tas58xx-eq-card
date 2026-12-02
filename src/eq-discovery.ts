import { EqBand } from './types';

const FREQ_SUFFIX_REGEX = /(\d+(?:[._]\d+)?)(k?hz)?$/i;

export function formatFreqLabel(freq: number): string {
  return freq >= 1000 ? `${Number((freq / 1000).toFixed(2))}k` : `${freq}`;
}

export function extractPrefix(entityId: string): string {
  return entityId.replace(/\d+(?:[._]\d+)?(k?hz)?$/i, '');
}

export function isLikelyEqEntity(entityId: string): boolean {
  return /eq|gain|\d+(?:[._]\d+)?k?hz$/i.test(entityId);
}

export function discoverBandsByPrefix(entityIds: string[], prefix: string): EqBand[] {
  if (!prefix) return [];

  return entityIds
    .filter((id) => id.startsWith(prefix))
    .map((id) => {
      const suffix = id.slice(prefix.length);
      const match = suffix.match(FREQ_SUFFIX_REGEX);
      const raw = match ? parseFloat(match[1].replace('_', '.')) : 0;
      const freq = match?.[2]?.toLowerCase() === 'khz' ? raw * 1000 : raw;
      return {
        entity: id,
        freq,
        label: formatFreqLabel(freq),
      };
    })
    .sort((a, b) => a.freq - b.freq);
}
