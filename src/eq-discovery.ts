import { EqBand } from './types';

const FREQ_SUFFIX_REGEX = /(\d+(?:[._]\d+)?)(k?hz)?$/i;
const EQ_OR_GAIN_TOKEN_REGEX = /(?:^|[._-])(?:eq|equalizer|gain)(?:[._-]|$)/i;
const HZ_SUFFIX_REGEX = /(?:^|[._-])\d+(?:[._]\d+)?k?hz$/i;

export function formatFreqLabel(freq: number): string {
  return freq >= 1000 ? `${Number((freq / 1000).toFixed(2))}k` : `${freq}`;
}

export function extractPrefix(entityId: string): string {
  return entityId.replace(/\d+(?:[._]\d+)?(k?hz)?$/i, '');
}

export function isLikelyEqEntity(entityId: string): boolean {
  return EQ_OR_GAIN_TOKEN_REGEX.test(entityId) || HZ_SUFFIX_REGEX.test(entityId);
}

export function discoverBandsByPrefix(entityIds: string[], prefix: string): EqBand[] {
  if (!prefix) return [];

  return entityIds
    .filter((id) => id.startsWith(prefix))
    .flatMap((id): EqBand[] => {
      const suffix = id.slice(prefix.length);
      const match = suffix.match(FREQ_SUFFIX_REGEX);
      if (!match) return [];

      const raw = parseFloat(match[1].replace('_', '.'));
      const freq = match[2]?.toLowerCase() === 'khz' ? raw * 1000 : raw;
      if (!Number.isFinite(freq) || freq <= 0) return [];

      return [
        {
          entity: id,
          freq,
          label: formatFreqLabel(freq),
        },
      ];
    })
    .sort((a, b) => a.freq - b.freq);
}
