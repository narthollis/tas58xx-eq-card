import { LitElement, html, svg, css, PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { HomeAssistant } from 'custom-card-helpers';
import { discoverBandsByPrefix, extractPrefix, formatFreqLabel } from './eq-discovery';
import { buildCurvePath, getGainBounds, snapAndClampGain } from './eq-math';
import { ChannelMode, EqBand, EqPreset, Tas58xxEqConfig } from './types';
import './tas58xx-eq-card-editor';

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
  @state() private _popoverOpen = false;
  private _dragMoved = false;
  private _localTimestamps: Record<string, number> = {};
  private readonly _clipId = `eq-clip-${Math.random().toString(36).slice(2, 9)}`;

  public connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('keydown', this._onKeyDown);
  }

  public disconnectedCallback(): void {
    window.removeEventListener('keydown', this._onKeyDown);
    super.disconnectedCallback();
  }

  private _onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this._popoverOpen) {
      this._closePopover();
    }
  };

  private _isInlineLayout(): boolean {
    return this._config?.layout === 'inline';
  }

  private _openPopover(): void {
    if (this._isInlineLayout() || this._getDisplayBands().length === 0) return;
    this._popoverOpen = true;
  }

  private _closePopover(): void {
    this._popoverOpen = false;
    this._draggingIndex = null;
    this._dragMoved = false;
  }

  public static getConfigElement(): HTMLElement {
    return document.createElement('tas58xx-eq-card-editor');
  }

  public static getStubConfig(hass: HomeAssistant): Partial<Tas58xxEqConfig> {
    const sampleEntity = Object.keys(hass?.states ?? {}).find((id) =>
      /^number\..*eq_gain_\d+/i.test(id)
    );
    const prefix = sampleEntity ? extractPrefix(sampleEntity) : 'number.louder_eq_gain_';

    return {
      title: 'TAS58xx Graphic EQ',
      device_prefix: prefix,
      curve_mode: 'biquad',
    };
  }

  public getCardSize(): number {
    return this._isInlineLayout() ? 7 : 4;
  }

  public getGridOptions() {
    return this._isInlineLayout()
      ? { columns: 12, min_columns: 6, rows: 6, min_rows: 5 }
      : { columns: 12, min_columns: 6, rows: 3, min_rows: 3 };
  }

  public setConfig(config: Tas58xxEqConfig): void {
    if (!config || typeof config !== 'object') {
      throw new Error('Invalid card configuration.');
    }

    const hasPrefixes = Boolean(
      config.device_prefix || config.left_prefix || config.right_prefix
    );
    if (config.bands?.length && hasPrefixes) {
      throw new Error(
        'Use either `bands` or entity prefixes (`device_prefix`, `left_prefix`, `right_prefix`), not both.'
      );
    }

    this._config = {
      min: -15,
      max: 15,
      step: 0.5,
      layout: 'popover',
      popover_curve: true,
      show_curve: false,
      curve_mode: 'biquad',
      q_factor: 1.41,
      invert_bypass: false,
      ...config,
    };
    this._popoverOpen = false;
  }

  private _isBiAmpMode(): boolean {
    return Boolean(this._config.left_prefix && this._config.right_prefix);
  }

  private _discoverByPrefix(prefix: string): EqBand[] {
    return discoverBandsByPrefix(Object.keys(this.hass?.states ?? {}), prefix);
  }

  private _getDisplayBands(): EqBand[] {
    if (this._config.bands?.length) {
      return this._config.bands.map((b) => ({
        entity: b.entity,
        freq: b.freq,
        label: b.label ?? formatFreqLabel(b.freq),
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

  private _findBandAtFrequency(bands: EqBand[], freq: number): EqBand | undefined {
    return bands.find((band) => Math.abs(band.freq - freq) < 1e-6);
  }

  private _getTargetEntitiesForIndex(idx: number, displayBands: EqBand[]): string[] {
    const displayBand = displayBands[idx];
    if (!this._isBiAmpMode() || this._activeChannel !== 'link') {
      return displayBand ? [displayBand.entity] : [];
    }
    if (!displayBand) return [];

    const leftBand = this._findBandAtFrequency(
      this._discoverByPrefix(this._config.left_prefix!),
      displayBand.freq
    );
    const rightBand = this._findBandAtFrequency(
      this._discoverByPrefix(this._config.right_prefix!),
      displayBand.freq
    );
    return [leftBand?.entity, rightBand?.entity].filter(
      (entity): entity is string => Boolean(entity)
    );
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

  private _getGainBounds() {
    return getGainBounds(this._config);
  }

  private _snapAndClampGain(rawDb: number): number {
    return snapAndClampGain(rawDb, this._getGainBounds());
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
    void this.hass
      .callService('switch', 'toggle', {
        entity_id: this._config.bypass_entity,
      })
      .catch(() => undefined);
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

  private _callSetValue(entityId: string, value: number): void {
    void this.hass
      .callService('number', 'set_value', {
        entity_id: entityId,
        value,
      })
      .catch(() => {
        if (this._localValues[entityId] !== value) return;
        const next = { ...this._localValues };
        delete next[entityId];
        delete this._localTimestamps[entityId];
        this._localValues = next;
      });
  }

  private _commitBandGain(idx: number, val: number, displayBands: EqBand[]): void {
    const targets = this._getTargetEntitiesForIndex(idx, displayBands);
    for (const entityId of targets) {
      this._callSetValue(entityId, val);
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
    (e.target as Element).setPointerCapture?.(e.pointerId);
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
        this._callSetValue(entityId, clamped);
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

  private _buildCurvePath(bands: EqBand[], width: number, height: number): string {
    const { min, max } = this._getGainBounds();
    return buildCurvePath({
      bands,
      values: bands.map((b) => this._getBandValue(b.entity)),
      width,
      height,
      min,
      max,
      curveMode: this._config.curve_mode ?? 'biquad',
      qFactor: this._config.q_factor ?? 1.41,
    });
  }

  private _renderCurve(
    displayBands: EqBand[],
    interactive: boolean,
    clipId: string,
    onActivate?: () => void
  ) {
    const svgW = 600;
    const svgH = 120;
    const { min, max } = this._getGainBounds();
    const zeroY = svgH - ((0 - min) / (max - min || 1)) * svgH;

    return html`
      <svg
        class="curve ${interactive ? 'interactive' : 'preview'}"
        viewBox="0 0 ${svgW} ${svgH}"
        preserveAspectRatio="none"
        role=${onActivate ? 'button' : 'img'}
        aria-label=${onActivate ? 'Open EQ controls' : 'EQ frequency response'}
        tabindex=${onActivate ? 0 : -1}
        @click=${onActivate}
        @keydown=${onActivate
          ? (e: KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onActivate();
              }
            }
          : undefined}
        @pointermove=${interactive
          ? (e: PointerEvent) => this._onSvgPointerMove(displayBands, e)
          : undefined}
        @pointerup=${interactive ? () => this._onSvgPointerUp(displayBands) : undefined}
        @pointercancel=${interactive ? () => this._onSvgPointerUp(displayBands) : undefined}
      >
        <defs>
          <clipPath id="${clipId}">
            <rect x="0" y="0" width="${svgW}" height="${svgH}" />
          </clipPath>
        </defs>
        ${min <= 0 && max >= 0
          ? svg`<line x1="0" y1="${zeroY}" x2="${svgW}" y2="${zeroY}" class="zero-line" />`
          : ''}
        <path
          d="${this._buildCurvePath(displayBands, svgW, svgH)}"
          class="eq-path"
          clip-path="url(#${clipId})"
        />

        ${displayBands.map((band, idx) => {
          const cx = ((idx + 0.5) / displayBands.length) * svgW;
          const val = this._getBandValue(band.entity);
          const cy = svgH - ((val - min) / (max - min || 1)) * svgH;
          const isDragging = interactive && this._draggingIndex === idx;

          return svg`
            <circle
              cx="${cx}"
              cy="${cy}"
              r="${isDragging ? 7 : 5}"
              class="eq-node ${isDragging ? 'dragging' : ''}"
              @pointerdown=${interactive
                ? (e: PointerEvent) => this._onNodePointerDown(idx, e)
                : undefined}
              @lostpointercapture=${interactive
                ? () => this._onSvgPointerUp(displayBands)
                : undefined}
            />
          `;
        })}
      </svg>
    `;
  }

  private _renderFaders(displayBands: EqBand[]) {
    const { min, max, step } = this._getGainBounds();
    return html`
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
    `;
  }

  private _renderPopover(displayBands: EqBand[]) {
    return html`
      <div class="popover-backdrop" @click=${this._closePopover}>
        <div
          class="popover"
          role="dialog"
          aria-modal="true"
          aria-label="${this._config.title ?? 'TAS58xx Graphic EQ'} controls"
          @click=${(e: Event) => e.stopPropagation()}
        >
          <div class="popover-header">
            <span class="popover-title">${this._config.title ?? 'TAS58xx Graphic EQ'}</span>
            <button class="btn popover-close" aria-label="Close" @click=${this._closePopover}>
              ✕
            </button>
          </div>
          ${this._config.popover_curve !== false
            ? this._renderCurve(displayBands, true, `${this._clipId}-popover`)
            : ''}
          ${this._renderFaders(displayBands)}
        </div>
      </div>
    `;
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
    const inline = this._isInlineLayout();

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
            : inline
              ? html`
                  ${this._config.show_curve
                    ? this._renderCurve(displayBands, true, `${this._clipId}-inline`)
                    : ''}
                  ${this._renderFaders(displayBands)}
                `
              : this._renderCurve(
                  displayBands,
                  false,
                  `${this._clipId}-preview`,
                  () => this._openPopover()
                )}
        </div>
      </ha-card>
      ${this._popoverOpen && !inline && displayBands.length > 0
        ? this._renderPopover(displayBands)
        : ''}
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
      box-sizing: border-box;
    }
    .curve.preview {
      margin-bottom: 0;
      cursor: pointer;
    }
    .curve.preview .eq-node {
      cursor: pointer;
    }
    .curve.preview:hover {
      background: var(--secondary-background-color);
      filter: brightness(1.05);
    }
    .popover-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.5);
    }
    .popover {
      width: min(760px, 100%);
      max-height: calc(100vh - 32px);
      overflow-y: auto;
      box-sizing: border-box;
      padding: 16px;
      border-radius: 12px;
      background: var(--card-background-color, #1c1c1c);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
    }
    .popover-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }
    .popover-title {
      font-size: 15px;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .popover-close {
      width: 30px;
      height: 30px;
      padding: 0;
      line-height: 1;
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
      grid-auto-columns: minmax(0, 1fr);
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
      min-width: 0;
    }
    .slider-wrap {
      position: relative;
      height: 140px;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    input[type='range'] {
      position: absolute;
      width: 130px;
      height: 20px;
      margin: 0;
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
