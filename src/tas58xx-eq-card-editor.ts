import { LitElement, html, css } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { HomeAssistant, LovelaceCardEditor, fireEvent } from 'custom-card-helpers';

export interface Tas58xxEqConfig {
  type: string;
  title?: string;
  device_prefix?: string;
  left_prefix?: string;
  right_prefix?: string;
  bypass_entity?: string;
  invert_bypass?: boolean;
  curve_mode?: 'biquad' | 'spline';
  q_factor?: number;
  min?: number;
  max?: number;
  step?: number;
  presets?: Array<{ name: string; gains: number[] | Record<number, number> }>;
  bands?: Array<{ entity: string; freq: number; label?: string }>;
}

@customElement('tas58xx-eq-card-editor')
export class Tas58xxEqCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: Tas58xxEqConfig;
  @state() private _biAmpMode = false;

  public setConfig(config: Tas58xxEqConfig): void {
    this._config = { ...config };
    this._biAmpMode = Boolean(config.left_prefix || config.right_prefix);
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

  /**
   * Strips trailing frequency suffix (e.g. "number.louder_eq_gain_25hz" -> "number.louder_eq_gain_")
   */
  private _extractPrefix(entityId: string): string {
    return entityId.replace(/\d+(k?hz)?$/i, '');
  }

  private _onModeToggle(biAmp: boolean): void {
    this._biAmpMode = biAmp;
    if (biAmp) {
      this._valueChanged({
        device_prefix: undefined,
        left_prefix: this._config.left_prefix ?? '',
        right_prefix: this._config.right_prefix ?? '',
      });
    } else {
      this._valueChanged({
        left_prefix: undefined,
        right_prefix: undefined,
        device_prefix: this._config.device_prefix ?? '',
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
          .entityFilter=${(entity: { entity_id: string }) => /eq_gain/i.test(entity.entity_id)}
          allow-custom-entity
          @value-changed=${(e: CustomEvent) => {
            const picked = e.detail.value as string;
            if (picked) {
              this._valueChanged({ [configKey]: this._extractPrefix(picked) });
            }
          }}
        ></ha-entity-picker>

        <ha-textfield
          .label="${label} Prefix"
          .value=${currentPrefix ?? ''}
          placeholder="number.louder_eq_gain_"
          @input=${(e: Event) => {
            const val = (e.target as HTMLInputElement).value;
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
          ? this._renderPrefixHelper('EQ Band', this._config.device_prefix, 'device_prefix')
          : html`
              ${this._renderPrefixHelper('Left Channel', this._config.left_prefix, 'left_prefix')}
              ${this._renderPrefixHelper('Right Channel', this._config.right_prefix, 'right_prefix')}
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

        <!-- Curve & Gain Settings -->
        <div class="grid-2">
          <ha-select
            label="Curve Style"
            .value=${this._config.curve_mode ?? 'biquad'}
            @selected=${(e: CustomEvent) => {
              const val = (e.target as HTMLSelectElement).value as 'biquad' | 'spline';
              if (val) this._valueChanged({ curve_mode: val });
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
              if (!Number.isNaN(val)) this._valueChanged({ q_factor: val });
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
              if (!Number.isNaN(val)) this._valueChanged({ min: val });
            }}
          ></ha-textfield>

          <ha-textfield
            label="Max dB"
            type="number"
            .value=${String(this._config.max ?? 15)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (!Number.isNaN(val)) this._valueChanged({ max: val });
            }}
          ></ha-textfield>

          <ha-textfield
            label="Step dB"
            type="number"
            step="0.1"
            .value=${String(this._config.step ?? 0.5)}
            @input=${(e: Event) => {
              const val = parseFloat((e.target as HTMLInputElement).value);
              if (!Number.isNaN(val)) this._valueChanged({ step: val });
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
  `;
}
