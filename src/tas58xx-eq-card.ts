import { LitElement, html, svg, css, PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { HomeAssistant, LovelaceCardConfig } from 'custom-card-helpers';
import './tas58xx-eq-card-editor';

interface EqBand {
  entity: string;
  freq: number;
  label: string;
}

interface EqPreset {
  name: string;
  gains: number[] | Record<number, number>;
}

type ChannelMode = 'left' | 'right' | 'link';

interface Tas58xxEqConfig extends LovelaceCardConfig {
  title?: string;
  device_prefix?: string;       // Standard 15-band prefix, e.g. "number.louder_eq_gain_"
  left_prefix?: string;         // Bi-amp Left prefix, e.g. "number.louder_pro_left_eq_gain_"
  right_prefix?: string;        // Bi-amp Right prefix, e.g. "number.louder_pro_right_eq_gain_"
  bypass_entity?: string;       // e.g. "switch.louder_pro_eq"
  invert_bypass?: boolean;
  bands?: Array<{ entity: string; freq: number; label?: string }>;
  presets?: EqPreset[];
  curve_mode?: 'biquad' | 'spline';
  q_factor?: number;
  min?: number;
  max?: number;
  step?: number;
}

const DEFAULT_PRESETS: EqPreset[] = [
  { name: 'Flat', gains: Array(15).fill(0) },
  { name: 'Bass Boost', gains: [5, 4.5, 3.5, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0.5, 1, 1] },
  { name: 'Vocal Clarity', gains: [-2, -1.5, -1, 0, 1, 2, 3, 3.5, 3, 2, 1, 0, -0.5, -1, -1] },
  { name: 'Late Night', gains: [-5, -4, -2, 0, 1, 1.5, 2, 2, 1.5, 1, 0, -1, -2, -3, -4] },
  { name: 'Loudness (V-Curve)', gains: [4.5, 3.5, 2, 0.5, -1, -1.5, -1, 0, 0.5, 1, 2, 3, 3.5, 4, 4] },
];

@customElement('tas58xx-eq-card')
export class Tas58xxEqCard extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: Tas58xxEqConfig;
  @state() private _localValues: Record<string, number> = {};
  @state() private _selectedPreset = '';
  @state() private _draggingFreq: number | null = null;
  @state() private _activeChannel: ChannelMode = 'left';

  public static getConfigElement(): HTMLElement {
    return document.createElement('tas58xx-eq-card-editor');
  }

  public static getStubConfig(hass: HomeAssistant): Partial<Tas58xxEqConfig> {
    const sampleEntity = Object.keys(hass.states).find((id) =>
      /^number\..*eq_gain_\d+/i.test(id)
    );
    const prefix = sampleEntity
      ? sampleEntity.replace(/\d+(k?hz)?$/i, '')
      : 'number.louder_eq_gain_';

    return {
      title: 'TAS58xx Graphic EQ',
      device_prefix: prefix,
      curve_mode: 'biquad',
    };
  }

  public setConfig(config: Tas58xxEqConfig): void {
    const hasSingle = Boolean(config.bands || config.device_prefix);
    const hasBiAmp = Boolean(config.left_prefix && config.right_prefix);

    if (!hasSingle && !hasBiAmp) {
      throw new Error(
        'Define "device_prefix" (15-band), "left_prefix" + "right_prefix" (30-band bi-amp), or explicit "bands".'
      );
    }

    this._config = {
      min: -15,
      max: 15,
      step: 0.5,
      curve_mode: 'biquad',
      q_factor: 1.41,
      invert_bypass: false,
      ...config,
    };
  }

  private _isBiAmpMode(): boolean {
    return Boolean(this._config.left_prefix && this._config.right_prefix);
  }

  private _discoverByPrefix(prefix: string): EqBand[] {
    return Object.keys(this.hass.states)
      .filter((id) => id.startsWith(prefix))
      .map((id) => {
        const match = id.match(/(\d+)(k?hz)?$/i);
        const raw = match ? parseInt(match[1], 10) : 0;
        const freq = match?.[2]?.toLowerCase() === 'khz' ? raw * 1000 : raw;
        return {
          entity: id,
          freq,
          label: freq >= 1000 ? `${freq / 1000}k` : `${freq}`,
        };
      })
      .sort((a, b) => a.freq - b.freq);
  }

  private _getDisplayBands(): EqBand[] {
    if (this._config.bands?.length) {
      return this._config.bands.map((b) => ({
        entity: b.entity,
        freq: b.freq,
        label: b.label ?? (b.freq >= 1000 ? `${b.freq / 1000}k` : `${b.freq}`),
      }));
    }

    if (this._isBiAmpMode()) {
      const prefix =
        this._activeChannel === 'right'
          ? this._config.right_prefix!
          : this._config.left_prefix!;
      return this._discoverByPrefix(prefix);
    }

    return this._discoverByPrefix(this._config.device_prefix!);
  }

  private _getTargetEntitiesForIndex(idx: number, displayBands: EqBand[]): string[] {
    if (!this._isBiAmpMode() || this._activeChannel !== 'link') {
      return displayBands[idx] ? [displayBands[idx].entity] : [];
    }
    const leftBands = this._discoverByPrefix(this._config.left_prefix!);
    const rightBands = this._discoverByPrefix(this._config.right_prefix!);
    return [leftBands[idx]?.entity, rightBands[idx]?.entity].filter(Boolean);
  }

  private _getBandValue(entityId: string): number {
    if (entityId in this._localValues) return this._localValues[entityId];
    const stateObj = this.hass?.states[entityId];
    const val = stateObj ? parseFloat(stateObj.state) : 0;
    return Number.isNaN(val) ? 0 : val;
  }

  private _isEqActive(): boolean {
    if (!this._config.bypass_entity) return true;
    const state = this.hass?.states[this._config.bypass_entity]?.state;
    const isOn = state === 'on';
    return this._config.invert_bypass ? !isOn : isOn;
  }

  protected updated(changedProps: PropertyValues): void {
    if (changedProps.has('hass') && Object.keys(this._localValues).length > 0) {
      const next = { ...this._localValues };
      for (const [id, localVal] of Object.entries(next)) {
        const haVal = parseFloat(this.hass?.states[id]?.state ?? '');
        if (haVal === localVal) delete next[id];
      }
      this._localValues = next;
    }
  }

  private _toggleBypass(): void {
    if (!this._config.bypass_entity) return;
    this.hass.callService('switch', 'toggle', {
      entity_id: this._config.bypass_entity,
    });
  }

  private _setBandGainLocal(idx: number, val: number, displayBands: EqBand[]): void {
    const targets = this._getTargetEntitiesForIndex(idx, displayBands);
    const next = { ...this._localValues };
    for (const entityId of targets) {
      next[entityId] = val;
    }
    this._localValues = next;
  }

  private _commitBandGain(idx: number, val: number, displayBands: EqBand[]): void {
    const targets = this._getTargetEntitiesForIndex(idx, displayBands);
    for (const entityId of targets) {
      this.hass.callService('number', 'set_value', {
        entity_id: entityId,
        value: val,
      });
    }
  }

  private _onInput(idx: number, displayBands: EqBand[], e: Event): void {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this._selectedPreset = '';
    this._setBandGainLocal(idx, val, displayBands);
  }

  private _onChange(idx: number, displayBands: EqBand[], e: Event): void {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this._commitBandGain(idx, val, displayBands);
  }

  // --- SVG Node Dragging ---

  private _onNodePointerDown(freq: number, e: PointerEvent): void {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    this._draggingFreq = freq;
    this._selectedPreset = '';
  }

  private _onSvgPointerMove(displayBands: EqBand[], e: PointerEvent): void {
    if (this._draggingFreq === null) return;
    const idx = displayBands.findIndex((b) => b.freq === this._draggingFreq);
    if (idx === -1) return;

    const svgEl = e.currentTarget as SVGSVGElement;
    const rect = svgEl.getBoundingClientRect();
    const min = this._config.min ?? -15;
    const max = this._config.max ?? 15;
    const step = this._config.step ?? 0.5;

    const ratio = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const rawDb = min + ratio * (max - min);
    const snappedDb = Math.round(rawDb / step) * step;

    this._setBandGainLocal(idx, snappedDb, displayBands);
  }

  private _onSvgPointerUp(displayBands: EqBand[]): void {
    if (this._draggingFreq === null) return;
    const idx = displayBands.findIndex((b) => b.freq === this._draggingFreq);
    this._draggingFreq = null;

    if (idx !== -1) {
      const finalVal = this._getBandValue(displayBands[idx].entity);
      this._commitBandGain(idx, finalVal, displayBands);
    }
  }

  // --- Presets & Reset ---

  private _applyGains(displayBands: EqBand[], getGain: (band: EqBand, idx: number) => number): void {
    const min = this._config.min ?? -15;
    const max = this._config.max ?? 15;
    const optimistic: Record<string, number> = { ...this._localValues };

    displayBands.forEach((band, idx) => {
      const clamped = Math.max(min, Math.min(max, getGain(band, idx)));
      const targets = this._getTargetEntitiesForIndex(idx, displayBands);

      for (const entityId of targets) {
        optimistic[entityId] = clamped;
        this.hass.callService('number', 'set_value', {
          entity_id: entityId,
          value: clamped,
        });
      }
    });

    this._localValues = optimistic;
  }

  private _resetFlat(displayBands: EqBand[]): void {
    this._selectedPreset = 'Flat';
    this._applyGains(displayBands, () => 0);
  }

  private _onPresetSelect(displayBands: EqBand[], presets: EqPreset[], e: Event): void {
    const name = (e.target as HTMLSelectElement).value;
    this._selectedPreset = name;
    const preset = presets.find((p) => p.name === name);
    if (!preset) return;

    this._applyGains(displayBands, (band, idx) => {
      if (Array.isArray(preset.gains)) return preset.gains[idx] ?? 0;
      return preset.gains[band.freq] ?? 0;
    });
  }

  // --- Curve Rendering (Biquad Summed vs. Spline) ---

  private _peakingBandDb(f: number, f0: number, gainDb: number, q: number, fs = 48000): number {
    if (Math.abs(gainDb) < 0.01 || f0 <= 0) return 0;

    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f0) / fs;
    const alpha = Math.sin(w0) / (2 * q);

    const b0 = 1 + alpha * A;
    const b1 = -2 * Math.cos(w0);
    const b2 = 1 - alpha * A;
    const a0 = 1 + alpha / A;
    const a1 = -2 * Math.cos(w0);
    const a2 = 1 - alpha / A;

    const w = (2 * Math.PI * f) / fs;
    const cosW = Math.cos(w);
    const cos2W = Math.cos(2 * w);
    const sinW = Math.sin(w);
    const sin2W = Math.sin(2 * w);

    const numRe = b0 + b1 * cosW + b2 * cos2W;
    const numIm = -(b1 * sinW + b2 * sin2W);
    const denRe = a0 + a1 * cosW + a2 * cos2W;
    const denIm = -(a1 * sinW + a2 * sin2W);

    const magSq = (numRe * numRe + numIm * numIm) / (denRe * denRe + denIm * denIm);
    return 10 * Math.log10(Math.max(magSq, 1e-12));
  }

  private _buildCurvePath(bands: EqBand[], width: number, height: number): string {
    if (bands.length === 0) return '';
    const min = this._config.min ?? -15;
    const max = this._config.max ?? 15;
    const range = max - min || 1;

    if (this._config.curve_mode === 'spline') {
      const coords = bands.map((b, idx) => {
        const x = ((idx + 0.5) / bands.length) * width;
        const val = this._getBandValue(b.entity);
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

    const q = this._config.q_factor ?? 1.41;
    const fMin = Math.max(20, bands[0].freq);
    const fMax = Math.max(fMin + 1, bands[bands.length - 1].freq);
    const logMin = Math.log10(fMin);
    const logMax = Math.log10(fMax);

    const samples = 120;
    const padX = (0.5 / bands.length) * width;
    const usableW = width - padX * 2;
    const points: string[] = [];

    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const freq = Math.pow(10, logMin + t * (logMax - logMin));
      let totalDb = 0;
      for (const band of bands) {
        totalDb += this._peakingBandDb(freq, band.freq, this._getBandValue(band.entity), q);
      }
      const x = padX + t * usableW;
      const y = height - ((totalDb - min) / range) * height;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }

    return `M ${points.join(' L ')}`;
  }

  protected render() {
    if (!this.hass || !this._config) return html``;
    const displayBands = this._getDisplayBands();
    const presets = this._config.presets?.length ? this._config.presets : DEFAULT_PRESETS;
    const eqActive = this._isEqActive();
    const min = this._config.min ?? -15;
    const max = this._config.max ?? 15;
    const step = this._config.step ?? 0.5;
    const svgW = 600;
    const svgH = 120;

    return html`
      <ha-card>
        <div class="header">
          <div class="title-group">
            <div class="title">${this._config.title ?? 'TAS58xx Graphic EQ'}</div>
            ${this._isBiAmpMode()
              ? html`
                  <div class="channel-switch" role="group" aria-label="EQ Channel">
                    ${(['left', 'right', 'link'] as ChannelMode[]).map(
                      (ch) => html`
                        <button
                          class="ch-btn ${this._activeChannel === ch ? 'active' : ''}"
                          @click=${() => (this._activeChannel = ch)}
                        >
                          ${ch === 'left' ? 'L' : ch === 'right' ? 'R' : 'Link'}
                        </button>
                      `
                    )}
                  </div>
                `
              : ''}
          </div>

          <div class="toolbar">
            <select
              class="preset-select"
              aria-label="EQ Preset"
              .value=${this._selectedPreset}
              @change=${(e: Event) => this._onPresetSelect(displayBands, presets, e)}
            >
              <option value="" disabled ?selected=${!this._selectedPreset}>Presets...</option>
              ${presets.map(
                (p) => html`<option value=${p.name} ?selected=${this._selectedPreset === p.name}>${p.name}</option>`
              )}
            </select>

            <button class="btn" @click=${() => this._resetFlat(displayBands)} title="Set all bands to 0 dB">
              Flat
            </button>

            ${this._config.bypass_entity
              ? html`
                  <button
                    class="btn bypass ${eqActive ? 'active' : 'bypassed'}"
                    @click=${this._toggleBypass}
                    title="Toggle hardware DSP EQ bypass"
                  >
                    ${eqActive ? 'EQ ON' : 'BYPASS'}
                  </button>
                `
              : ''}
          </div>
        </div>

        <div class="card-content ${eqActive ? '' : 'dimmed'}">
          <svg
            class="curve"
            viewBox="0 0 ${svgW} ${svgH}"
            preserveAspectRatio="none"
            @pointermove=${(e: PointerEvent) => this._onSvgPointerMove(displayBands, e)}
            @pointerup=${() => this._onSvgPointerUp(displayBands)}
            @pointercancel=${() => this._onSvgPointerUp(displayBands)}
          >
            <line x1="0" y1="${svgH / 2}" x2="${svgW}" y2="${svgH / 2}" class="zero-line" />
            <path d="${this._buildCurvePath(displayBands, svgW, svgH)}" class="eq-path" />

            ${displayBands.map((band, idx) => {
              const cx = ((idx + 0.5) / displayBands.length) * svgW;
              const val = this._getBandValue(band.entity);
              const cy = svgH - ((val - min) / (max - min || 1)) * svgH;
              const isDragging = this._draggingFreq === band.freq;

              return svg`
                <circle
                  cx="${cx}"
                  cy="${cy}"
                  r="${isDragging ? 7 : 5}"
                  class="eq-node ${isDragging ? 'dragging' : ''}"
                  @pointerdown=${(e: PointerEvent) => this._onNodePointerDown(band.freq, e)}
                />
              `;
            })}
          </svg>

          <div class="faders">
            ${displayBands.map((band, idx) => {
              const val = this._getBandValue(band.entity);
              return html`
                <div class="band">
                  <span class="db">${val > 0 ? `+${val}` : val}</span>
                  <div class="slider-wrap">
                    <input
                      type="range"
                      min="${min}"
                      max="${max}"
                      step="${step}"
                      .value="${String(val)}"
                      @input=${(e: Event) => this._onInput(idx, displayBands, e)}
                      @change=${(e: Event) => this._onChange(idx, displayBands, e)}
                    />
                  </div>
                  <span class="freq">${band.label}</span>
                </div>
              `;
            })}
          </div>
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 16px 16px 4px;
    }
    .title-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .title {
      font-size: 16px;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .channel-switch {
      display: inline-flex;
      border: 1px solid var(--divider-color);
      border-radius: 6px;
      overflow: hidden;
    }
    .ch-btn {
      height: 26px;
      padding: 0 9px;
      border: none;
      border-right: 1px solid var(--divider-color);
      background: var(--secondary-background-color);
      color: var(--secondary-text-color);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .ch-btn:last-child {
      border-right: none;
    }
    .ch-btn.active {
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
    }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .preset-select,
    .btn {
      height: 30px;
      padding: 0 10px;
      border-radius: 6px;
      border: 1px solid var(--divider-color);
      background: var(--secondary-background-color);
      color: var(--primary-text-color);
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
    }
    .btn:hover,
    .preset-select:hover {
      border-color: var(--primary-color);
    }
    .btn.bypass.active {
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
      border-color: var(--primary-color);
      font-weight: 600;
    }
    .btn.bypass.bypassed {
      background: var(--warning-color, #ff9800);
      color: #000;
      border-color: transparent;
      font-weight: 600;
    }
    .card-content {
      transition: opacity 0.2s ease;
    }
    .card-content.dimmed {
      opacity: 0.45;
    }
    .curve {
      width: 100%;
      height: 120px;
      background: var(--secondary-background-color);
      border-radius: 8px;
      margin-bottom: 12px;
      touch-action: none;
      overflow: visible;
    }
    .zero-line {
      stroke: var(--divider-color);
      stroke-dasharray: 4 4;
      stroke-width: 1;
    }
    .eq-path {
      fill: none;
      stroke: var(--primary-color);
      stroke-width: 2.5;
      stroke-linecap: round;
    }
    .eq-node {
      fill: var(--card-background-color, #1c1c1c);
      stroke: var(--primary-color);
      stroke-width: 2.5;
      cursor: ns-resize;
      transition: r 0.1s ease;
    }
    .eq-node:hover,
    .eq-node.dragging {
      fill: var(--primary-color);
    }
    .faders {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      gap: 4px;
      align-items: center;
    }
    .band {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .slider-wrap {
      height: 140px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    input[type='range'] {
      width: 130px;
      transform: rotate(-90deg);
      accent-color: var(--primary-color);
      cursor: pointer;
    }
    .db,
    .freq {
      font-size: 11px;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
  `;
}

(window as any).customCards = (window as any).customCards || [];
(window as any).customCards.push({
  type: 'tas58xx-eq-card',
  name: 'TAS58xx Graphic EQ Card',
  description: '15/30-band graphic EQ card with biquad curve, presets & bypass for ESPHome TAS58xx amps',
});
