import { LitElement, html, svg, css, PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { HomeAssistant } from 'custom-card-helpers';
import { ChannelMode, EqBand, EqPreset, Tas58xxEqConfig } from './types';
import './tas58xx-eq-card-editor';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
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
  @state() private _draggingIndex: number | null = null;
  @state() private _activeChannel: ChannelMode = 'left';
  private _dragMoved = false;
  private _localTimestamps: Record<string, number> = {};
  private readonly _clipId = `eq-clip-${Math.random().toString(36).slice(2, 9)}`;

  public static getConfigElement(): HTMLElement {
    return document.createElement('tas58xx-eq-card-editor');
  }

  public static getStubConfig(hass: HomeAssistant): Partial<Tas58xxEqConfig> {
    const sampleEntity = Object.keys(hass?.states ?? {}).find((id) =>
      /^number\..*eq_gain_\d+/i.test(id)
    );
    const prefix = sampleEntity
      ? sampleEntity.replace(/\d+(?:[._]\d+)?(k?hz)?$/i, '')
      : 'number.louder_eq_gain_';

    return {
      title: 'TAS58xx Graphic EQ',
      device_prefix: prefix,
      curve_mode: 'biquad',
    };
  }

  public getCardSize(): number {
    return 7;
  }

  public getGridOptions() {
    return {
      columns: 12,
      min_columns: 6,
      rows: 6,
      min_rows: 5,
    };
  }

  public setConfig(config: Tas58xxEqConfig): void {
    if (!config || typeof config !== 'object') {
      throw new Error('Invalid card configuration.');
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

  private _formatFreqLabel(freq: number): string {
    return freq >= 1000 ? `${Number((freq / 1000).toFixed(2))}k` : `${freq}`;
  }

  private _discoverByPrefix(prefix: string): EqBand[] {
    if (!prefix) return [];
    return Object.keys(this.hass?.states ?? {})
      .filter((id) => id.startsWith(prefix))
      .map((id) => {
        const suffix = id.slice(prefix.length);
        const match = suffix.match(/(\d+(?:[._]\d+)?)(k?hz)?$/i);
        const raw = match ? parseFloat(match[1].replace('_', '.')) : 0;
        const freq = match?.[2]?.toLowerCase() === 'khz' ? raw * 1000 : raw;
        return {
          entity: id,
          freq,
          label: this._formatFreqLabel(freq),
        };
      })
      .sort((a, b) => a.freq - b.freq);
  }

  private _getDisplayBands(): EqBand[] {
    if (this._config.bands?.length) {
      return this._config.bands.map((b) => ({
        entity: b.entity,
        freq: b.freq,
        label: b.label ?? this._formatFreqLabel(b.freq),
      }));
    }

    if (this._isBiAmpMode()) {
      const prefix =
        this._activeChannel === 'right'
          ? this._config.right_prefix!
          : this._config.left_prefix!;
      return this._discoverByPrefix(prefix);
    }

    return this._discoverByPrefix(this._config.device_prefix ?? '');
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

  private _getGainBounds(): { min: number; max: number; step: number } {
    const rawMin = Number.isFinite(this._config.min) ? this._config.min! : -15;
    const rawMax = Number.isFinite(this._config.max) ? this._config.max! : 15;
    const rawStep = Number.isFinite(this._config.step) ? this._config.step! : 0.5;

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

  private _decimalPlaces(num: number): number {
    const str = num.toString().toLowerCase();
    if (str.includes('e-')) {
      const [base, exp] = str.split('e-');
      const frac = base.split('.')[1]?.length ?? 0;
      return frac + parseInt(exp, 10);
    }
    return str.split('.')[1]?.length ?? 0;
  }

  private _snapAndClampGain(rawDb: number): number {
    const { min, max, step } = this._getGainBounds();
    const snapped = Math.round(rawDb / step) * step;
    const clamped = Math.max(min, Math.min(max, snapped));
    const decimals = Math.min(
      6,
      Math.max(this._decimalPlaces(step), this._decimalPlaces(min), this._decimalPlaces(max))
    );
    return Number(clamped.toFixed(decimals)) || 0;
  }

  protected willUpdate(changedProps: PropertyValues): void {
    if (!changedProps.has('hass') || Object.keys(this._localValues).length === 0) {
      return;
    }

    const now = Date.now();
    const isDragging = this._draggingIndex !== null;
    const next = { ...this._localValues };
    let changed = false;

    for (const [id, localVal] of Object.entries(next)) {
      const haVal = parseFloat(this.hass?.states[id]?.state ?? '');
      const converged = !Number.isNaN(haVal) && Math.abs(haVal - localVal) < 1e-4;
      const expired = !isDragging && now - (this._localTimestamps[id] ?? 0) > 5000;

      if (converged || expired) {
        delete next[id];
        delete this._localTimestamps[id];
        changed = true;
      }
    }

    if (changed) {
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
    const now = Date.now();
    for (const entityId of targets) {
      next[entityId] = val;
      this._localTimestamps[entityId] = now;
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

  private _onNodePointerDown(idx: number, e: PointerEvent): void {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    this._draggingIndex = idx;
    this._dragMoved = false;
  }

  private _onSvgPointerMove(displayBands: EqBand[], e: PointerEvent): void {
    if (this._draggingIndex === null) return;
    const idx = this._draggingIndex;
    if (idx < 0 || idx >= displayBands.length) return;

    const svgEl = e.currentTarget as SVGSVGElement;
    const rect = svgEl.getBoundingClientRect();
    if (rect.height <= 0) return;

    const { min, max } = this._getGainBounds();
    const ratio = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const rawDb = min + ratio * (max - min);
    const snappedDb = this._snapAndClampGain(rawDb);

    if (snappedDb !== this._getBandValue(displayBands[idx].entity)) {
      this._dragMoved = true;
      this._selectedPreset = '';
      this._setBandGainLocal(idx, snappedDb, displayBands);
    }
  }

  private _onSvgPointerUp(displayBands: EqBand[]): void {
    if (this._draggingIndex === null) return;
    const idx = this._draggingIndex;
    const moved = this._dragMoved;
    this._draggingIndex = null;
    this._dragMoved = false;

    if (moved && idx >= 0 && idx < displayBands.length) {
      const finalVal = this._getBandValue(displayBands[idx].entity);
      this._commitBandGain(idx, finalVal, displayBands);
    }
  }

  // --- Presets & Reset ---

  private _applyGains(displayBands: EqBand[], getGain: (band: EqBand, idx: number) => number): void {
    const { min, max } = this._getGainBounds();
    const optimistic: Record<string, number> = { ...this._localValues };
    const now = Date.now();

    displayBands.forEach((band, idx) => {
      const clamped = Math.max(min, Math.min(max, getGain(band, idx)));
      const targets = this._getTargetEntitiesForIndex(idx, displayBands);

      for (const entityId of targets) {
        const haVal = parseFloat(this.hass?.states[entityId]?.state ?? '');
        const alreadyAtTarget = !Number.isNaN(haVal) && Math.abs(haVal - clamped) < 1e-4;

        if (alreadyAtTarget) {
          delete optimistic[entityId];
          delete this._localTimestamps[entityId];
          continue;
        }

        optimistic[entityId] = clamped;
        this._localTimestamps[entityId] = now;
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

  private _computePeakingCoeffs(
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

  private _evalBiquadDb(f: number, coeffsList: BiquadCoeffs[], fs = 48000): number {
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

  private _buildCurvePath(bands: EqBand[], width: number, height: number): string {
    if (bands.length === 0) return '';
    const { min, max } = this._getGainBounds();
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
    const coeffsList: BiquadCoeffs[] = [];
    for (const band of bands) {
      const coeffs = this._computePeakingCoeffs(band.freq, this._getBandValue(band.entity), q);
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
        const totalDb = this._evalBiquadDb(freq, coeffsList);
        const x = t * width;
        const y = height - ((totalDb - min) / range) * height;
        points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return `M ${points.join(' L ')}`;
    }

    // Piecewise log-frequency interpolation between node column centers so curve peaks align with nodes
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
        const totalDb = this._evalBiquadDb(freq, coeffsList);
        const x = x0 + t * (x1 - x0);
        const y = height - ((totalDb - min) / range) * height;
        points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
    }

    return `M ${points.join(' L ')}`;
  }

  private _renderEmptyState() {
    const hasLeft = Boolean(this._config.left_prefix);
    const hasRight = Boolean(this._config.right_prefix);

    if (hasLeft !== hasRight) {
      return html`
        <div class="empty-state">
          Enter both <code>left_prefix</code> and <code>right_prefix</code> for 30-band bi-amp mode.
        </div>
      `;
    }

    if (!this._config.bands?.length && !this._config.device_prefix && !this._isBiAmpMode()) {
      return html`
        <div class="empty-state">
          Configure <code>device_prefix</code>, <code>left_prefix</code> +
          <code>right_prefix</code>, or explicit <code>bands</code> to get started.
        </div>
      `;
    }

    const target = this._isBiAmpMode()
      ? this._activeChannel === 'right'
        ? this._config.right_prefix
        : this._config.left_prefix
      : this._config.device_prefix ?? 'bands';

    return html`
      <div class="empty-state">
        No EQ band entities matched <code>${target}</code>. Check your prefix or entity availability.
      </div>
    `;
  }

  protected render() {
    if (!this.hass || !this._config) return html``;
    const displayBands = this._getDisplayBands();
    const presets = this._config.presets?.length ? this._config.presets : DEFAULT_PRESETS;
    const eqActive = this._isEqActive();
    const { min, max, step } = this._getGainBounds();
    const svgW = 600;
    const svgH = 120;
    const zeroY = svgH - ((0 - min) / (max - min || 1)) * svgH;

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
                          aria-pressed=${this._activeChannel === ch}
                          @click=${() => {
                            if (this._activeChannel !== ch) {
                              this._activeChannel = ch;
                              this._selectedPreset = '';
                            }
                          }}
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
              ?disabled=${displayBands.length === 0}
              @change=${(e: Event) => this._onPresetSelect(displayBands, presets, e)}
            >
              <option value="" disabled>Presets...</option>
              ${presets.map((p) => html`<option value=${p.name}>${p.name}</option>`)}
            </select>

            <button
              class="btn"
              ?disabled=${displayBands.length === 0}
              @click=${() => this._resetFlat(displayBands)}
              title="Set all bands to 0 dB"
            >
              Flat
            </button>

            ${this._config.bypass_entity
              ? html`
                  <button
                    class="btn bypass ${eqActive ? 'active' : 'bypassed'}"
                    aria-pressed=${eqActive}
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
          ${displayBands.length === 0
            ? this._renderEmptyState()
            : html`
                <svg
                  class="curve"
                  viewBox="0 0 ${svgW} ${svgH}"
                  preserveAspectRatio="none"
                  @pointermove=${(e: PointerEvent) => this._onSvgPointerMove(displayBands, e)}
                  @pointerup=${() => this._onSvgPointerUp(displayBands)}
                  @pointercancel=${() => this._onSvgPointerUp(displayBands)}
                >
                  <defs>
                    <clipPath id="${this._clipId}">
                      <rect x="0" y="0" width="${svgW}" height="${svgH}" />
                    </clipPath>
                  </defs>
                  ${min <= 0 && max >= 0
                    ? svg`<line x1="0" y1="${zeroY}" x2="${svgW}" y2="${zeroY}" class="zero-line" />`
                    : ''}
                  <path
                    d="${this._buildCurvePath(displayBands, svgW, svgH)}"
                    class="eq-path"
                    clip-path="url(#${this._clipId})"
                  />

                  ${displayBands.map((band, idx) => {
                    const cx = ((idx + 0.5) / displayBands.length) * svgW;
                    const val = this._getBandValue(band.entity);
                    const cy = svgH - ((val - min) / (max - min || 1)) * svgH;
                    const isDragging = this._draggingIndex === idx;

                    return svg`
                      <circle
                        cx="${cx}"
                        cy="${cy}"
                        r="${isDragging ? 7 : 5}"
                        class="eq-node ${isDragging ? 'dragging' : ''}"
                        @pointerdown=${(e: PointerEvent) => this._onNodePointerDown(idx, e)}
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
                            aria-label="${band.label} Hz gain"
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
              `}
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
    .btn:hover:not(:disabled),
    .preset-select:hover:not(:disabled) {
      border-color: var(--primary-color);
    }
    .btn:disabled,
    .preset-select:disabled {
      opacity: 0.5;
      cursor: not-allowed;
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
    .empty-state {
      padding: 24px 12px;
      text-align: center;
      font-size: 13px;
      color: var(--secondary-text-color);
      background: var(--secondary-background-color);
      border-radius: 8px;
    }
    .faders {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(26px, 1fr);
      gap: 4px;
      align-items: center;
      overflow-x: auto;
      padding-bottom: 4px;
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
