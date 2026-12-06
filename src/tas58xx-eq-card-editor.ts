import { LitElement, html, css } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { HomeAssistant, LovelaceCardEditor, fireEvent } from 'custom-card-helpers';
import { extractPrefix, isLikelyEqEntity } from './eq-discovery';
import { CardLayout, CurveMode, Tas58xxEqConfig } from './types';

@customElement('tas58xx-eq-card-editor')
export class Tas58xxEqCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: Tas58xxEqConfig;
  @state() private _biAmpMode = false;
  private _draftDevicePrefix = '';
  private _draftLeftPrefix = '';
  private _draftRightPrefix = '';

  public connectedCallback(): void {
    super.connectedCallback();
    void this._ensureEntityPickerLoaded();
  }

  private async _ensureEntityPickerLoaded(): Promise<void> {
    if (customElements.get('ha-entity-picker')) return;
    const loadHelpers = (
      window as unknown as {
        loadCardHelpers?: () => Promise<{
          createCardElement: (config: { type: string; entities: unknown[] }) => Promise<{
            constructor?: { getConfigElement?: () => Promise<unknown> };
          }>;
        }>;
      }
    ).loadCardHelpers;
    if (!loadHelpers) return;
    try {
      const helpers = await loadHelpers();
      const card = await helpers.createCardElement({ type: 'entities', entities: [] });
      await card?.constructor?.getConfigElement?.();
    } catch {
      // Ignore if HA helper lazy-loading isn't available in this environment
    }
  }

  public setConfig(config: Tas58xxEqConfig): void {
    this._config = { ...config };
    if (config.device_prefix !== undefined) this._draftDevicePrefix = config.device_prefix;
    if (config.left_prefix !== undefined) this._draftLeftPrefix = config.left_prefix;
    if (config.right_prefix !== undefined) this._draftRightPrefix = config.right_prefix;

    if (config.left_prefix || config.right_prefix) {
      this._biAmpMode = true;
    } else if (config.device_prefix) {
      this._biAmpMode = false;
    }
  }

  private _valueChanged(updates: Partial<Tas58xxEqConfig>): void {
    if (!this._config) return;
    const nextConfig: Tas58xxEqConfig = { ...this._config, ...updates };

    // Remove empty string keys so YAML stays clean
    (Object.keys(nextConfig) as Array<keyof Tas58xxEqConfig>).forEach((key) => {
      if (nextConfig[key] === '' || nextConfig[key] === undefined) {
        delete nextConfig[key];
      }
    });

    this._config = nextConfig;
    fireEvent(this, 'config-changed', { config: nextConfig });
  }

  private _extractPrefix(entityId: string): string {
    return extractPrefix(entityId);
  }

  private _getLayout(): CardLayout {
    return this._config.layout === 'inline' ? 'inline' : 'popover';
  }

  private _onLayoutChange(layout: CardLayout): void {
    if (this._getLayout() === layout) return;
    this._valueChanged({ layout: layout === 'popover' ? undefined : layout });
  }

  private _onModeToggle(biAmp: boolean): void {
    if (this._biAmpMode === biAmp) return;
    this._biAmpMode = biAmp;

    if (biAmp) {
      this._draftDevicePrefix = this._config.device_prefix ?? this._draftDevicePrefix;
      this._valueChanged({
        device_prefix: undefined,
        left_prefix: this._draftLeftPrefix || undefined,
        right_prefix: this._draftRightPrefix || undefined,
      });
    } else {
      this._draftLeftPrefix = this._config.left_prefix ?? this._draftLeftPrefix;
      this._draftRightPrefix = this._config.right_prefix ?? this._draftRightPrefix;
      this._valueChanged({
        left_prefix: undefined,
        right_prefix: undefined,
        device_prefix: this._draftDevicePrefix || undefined,
      });
    }
  }

  private _renderPrefixHelper(
    label: string,
    currentPrefix: string | undefined,
    configKey: 'device_prefix' | 'left_prefix' | 'right_prefix'
  ) {
    return html`
      <div class="prefix-group">
        <ha-entity-picker
          .hass=${this.hass}
          .label="${label} (pick any band to auto-fill prefix)"
          .includeDomains=${['number']}
          .entityFilter=${(entity: { entity_id: string }) => isLikelyEqEntity(entity.entity_id)}
          allow-custom-entity
          @value-changed=${(e: CustomEvent) => {
            const picked = e.detail.value as string;
            if (picked) {
              const extracted = this._extractPrefix(picked);
              if (configKey === 'device_prefix') this._draftDevicePrefix = extracted;
              else if (configKey === 'left_prefix') this._draftLeftPrefix = extracted;
              else this._draftRightPrefix = extracted;
              this._valueChanged({ [configKey]: extracted });
            }
          }}
        ></ha-entity-picker>

        <ha-textfield
          .label="${label} Prefix"
          .value=${currentPrefix ?? ''}
          placeholder="number.louder_eq_gain_"
          @input=${(e: Event) => {
            const val = (e.target as HTMLInputElement).value;
            if (configKey === 'device_prefix') this._draftDevicePrefix = val;
            else if (configKey === 'left_prefix') this._draftLeftPrefix = val;
            else this._draftRightPrefix = val;
            this._valueChanged({ [configKey]: val });
          }}
        ></ha-textfield>
      </div>
    `;
  }

  protected render() {
    if (!this.hass || !this._config) return html``;

    return html`
      <div class="editor">
        <!-- Card Title -->
        <ha-textfield
          label="Card Title"
          .value=${this._config.title ?? ''}
          placeholder="TAS58xx Graphic EQ"
          @input=${(e: Event) =>
            this._valueChanged({ title: (e.target as HTMLInputElement).value })}
        ></ha-textfield>

        <!-- Manual bands notice -->
        ${this._config.bands?.length
          ? html`
              <div class="notice">
                Manual <code>bands:</code> (${this._config.bands.length}) configured in YAML.
                Remove <code>bands:</code> to use entity prefixes; prefix options cannot be
                combined with manual bands.
              </div>
            `
          : html`
              <!-- Channel Mode Switcher -->
              <div class="mode-row">
                <span class="label">Channel Mode</span>
                <div class="segmented">
                  <button
                    type="button"
                    class=${!this._biAmpMode ? 'active' : ''}
                    @click=${() => this._onModeToggle(false)}
                  >
                    15-Band (Stereo)
                  </button>
                  <button
                    type="button"
                    class=${this._biAmpMode ? 'active' : ''}
                    @click=${() => this._onModeToggle(true)}
                  >
                    30-Band (Bi-Amp L/R)
                  </button>
                </div>
              </div>

              <!-- Entity Prefix Pickers -->
              ${!this._biAmpMode
                ? this._renderPrefixHelper(
                    'EQ Band',
                    this._config.device_prefix,
                    'device_prefix'
                  )
                : html`
                    ${this._renderPrefixHelper(
                      'Left Channel',
                      this._config.left_prefix,
                      'left_prefix'
                    )}
                    ${this._renderPrefixHelper(
                      'Right Channel',
                      this._config.right_prefix,
                      'right_prefix'
                    )}
                  `}
            `}

        <!-- Hardware EQ Bypass Switch -->
        <ha-entity-picker
          .hass=${this.hass}
          label="Hardware EQ Bypass Switch (Optional)"
          .value=${this._config.bypass_entity ?? ''}
          .includeDomains=${['switch']}
          allow-custom-entity
          @value-changed=${(e: CustomEvent) =>
            this._valueChanged({ bypass_entity: e.detail.value ?? '' })}
        ></ha-entity-picker>

        ${this._config.bypass_entity
          ? html`
              <label class="switch-row">
                <span>Invert Bypass Switch (ON = Bypassed)</span>
                <ha-switch
                  .checked=${Boolean(this._config.invert_bypass)}
                  @change=${(e: Event) =>
                    this._valueChanged({
                      invert_bypass: (e.target as HTMLInputElement).checked,
                    })}
                ></ha-switch>
              </label>
            `
          : ''}

        <!-- Display Style -->
        <div class="mode-row">
          <span class="label">Display Style</span>
          <div class="segmented">
            <button
              type="button"
              class=${this._getLayout() === 'popover' ? 'active' : ''}
              @click=${() => this._onLayoutChange('popover')}
            >
              Graph + Popover
            </button>
            <button
              type="button"
              class=${this._getLayout() === 'inline' ? 'active' : ''}
              @click=${() => this._onLayoutChange('inline')}
            >
              Inline Faders
            </button>
          </div>
        </div>

        ${this._getLayout() === 'inline'
          ? html`
              <label class="switch-row">
                <span>Show Frequency Response Chart</span>
                <ha-switch
                  .checked=${Boolean(this._config.show_curve)}
                  @change=${(e: Event) =>
                    this._valueChanged({
                      show_curve: (e.target as HTMLInputElement).checked || undefined,
                    })}
                ></ha-switch>
              </label>
            `
          : html`
              <label class="switch-row">
                <span>Show Live Chart in Popover</span>
                <ha-switch
                  .checked=${this._config.popover_curve !== false}
                  @change=${(e: Event) =>
                    this._valueChanged({
                      popover_curve: (e.target as HTMLInputElement).checked
                        ? undefined
                        : false,
                    })}
                ></ha-switch>
              </label>
            `}

        <!-- Curve & Gain Settings -->
        <div class="grid-2">
          <ha-select
            label="Curve Style"
            .value=${this._config.curve_mode ?? 'biquad'}
            @selected=${(e: CustomEvent) => {
              const val = (e.target as HTMLSelectElement).value as CurveMode;
              const current = this._config.curve_mode ?? 'biquad';
              if (val && val !== current) {
                this._valueChanged({ curve_mode: val });
              }
            }}
            @closed=${(e: Event) => e.stopPropagation()}
          >
            <mwc-list-item value="biquad">Biquad Summed (Acoustic)</mwc-list-item>
            <mwc-list-item value="spline">Smooth Spline</mwc-list-item>
          </ha-select>

          <ha-textfield
            label="Q Factor (Biquad Width)"
            type="number"
            step="0.05"
            min="0.2"
            max="10"
            .value=${String(this._config.q_factor ?? 1.41)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (Number.isFinite(val) && val > 0) this._valueChanged({ q_factor: val });
            }}
          ></ha-textfield>
        </div>

        <div class="grid-3">
          <ha-textfield
            label="Min dB"
            type="number"
            .value=${String(this._config.min ?? -15)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (Number.isFinite(val)) this._valueChanged({ min: val });
            }}
          ></ha-textfield>

          <ha-textfield
            label="Max dB"
            type="number"
            .value=${String(this._config.max ?? 15)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (Number.isFinite(val)) this._valueChanged({ max: val });
            }}
          ></ha-textfield>

          <ha-textfield
            label="Step dB"
            type="number"
            step="0.1"
            min="0.05"
            .value=${String(this._config.step ?? 0.5)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (Number.isFinite(val) && val > 0) this._valueChanged({ step: val });
            }}
          ></ha-textfield>
        </div>

        <p class="hint">
          Tip: Custom EQ presets can be added in the YAML editor under <code>presets:</code>.
        </p>
      </div>
    `;
  }

  static styles = css`
    .editor {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 8px 0;
    }
    ha-textfield,
    ha-entity-picker,
    ha-select {
      width: 100%;
    }
    .prefix-group {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      border-radius: 8px;
      background: var(--secondary-background-color);
    }
    .mode-row,
    .switch-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 14px;
      color: var(--primary-text-color);
    }
    .segmented {
      display: inline-flex;
      border: 1px solid var(--divider-color);
      border-radius: 6px;
      overflow: hidden;
    }
    .segmented button {
      padding: 6px 10px;
      border: none;
      background: var(--secondary-background-color);
      color: var(--primary-text-color);
      font-size: 12px;
      cursor: pointer;
    }
    .segmented button.active {
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
      font-weight: 500;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px;
    }
    .hint {
      margin: 0;
      font-size: 12px;
      color: var(--secondary-text-color);
    }
    .notice {
      padding: 10px 12px;
      border-radius: 8px;
      border-left: 3px solid var(--info-color, var(--primary-color));
      background: var(--secondary-background-color);
      font-size: 12px;
      color: var(--primary-text-color);
    }
  `;
}
