import { LovelaceCardConfig } from 'custom-card-helpers';

export interface EqBand {
  entity: string;
  freq: number;
  label: string;
}

export interface EqBandConfig {
  entity: string;
  freq: number;
  label?: string;
}

export interface EqPreset {
  name: string;
  gains: number[] | Record<number, number>;
}

export type ChannelMode = 'left' | 'right' | 'link';
export type CurveMode = 'biquad' | 'spline';
export type CardLayout = 'popover' | 'inline';

export interface Tas58xxEqConfig extends LovelaceCardConfig {
  title?: string;
  device_prefix?: string;
  left_prefix?: string;
  right_prefix?: string;
  bypass_entity?: string;
  invert_bypass?: boolean;
  bands?: EqBandConfig[];
  presets?: EqPreset[];
  layout?: CardLayout;
  popover_curve?: boolean;
  show_curve?: boolean;
  curve_mode?: CurveMode;
  q_factor?: number;
  min?: number;
  max?: number;
  step?: number;
}
