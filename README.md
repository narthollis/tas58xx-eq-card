# TAS58xx Graphic EQ Card

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://github.com/hacs/integration)
[![GitHub Release](https://img.shields.io/github/release/narthollis/tas58xx-eq-card.svg)](https://github.com/narthollis/tas58xx-eq-card/releases)
[![License](https://img.shields.io/github/license/narthollis/tas58xx-eq-card.svg)](LICENSE)

A Lovelace graphic EQ card for Home Assistant designed for **TI TAS5805M / TAS5825M** DSP amplifiers running ESPHome's `tas58xx` component.

Developed and tested against **Sonocotta Esparagus Louder** and **Esparagus Louder Pro** boards (including Music Assistant / Sendspin setups), and compatible with any ESPHome or Home Assistant device exposing multi-band `number` EQ entities.

---

## Features

* **Graph-First Popover Layout:** The card defaults to a compact rendered frequency-response graph. Click or tap the graph to open a popover with the band faders and (by default) a live-updating chart that moves with the sliders.
* **Inline Layout Still Available:** Set `layout: inline` to keep the classic always-visible faders, and optionally `show_curve: true` to drag control nodes directly on an inline curve.
* **Biquad Summed Response:** Models the overlapping acoustic response of all 15 cascading peaking filters (`curve_mode: biquad`), with an optional `spline` mode.
* **15-Band Stereo & 30-Band Bi-Amp Support:** Automatically switches to a **L / R / Link** channel bar when `left_prefix` and `right_prefix` are configured (ideal for active 2-way speakers on the Louder Pro).
* **Hardware A/B Bypass & Reset:** Optional header toggle bound to your ESPHome `switch.*_eq` entity plus a one-tap **Flat** (`0 dB`) reset button.
* **Built-in & Custom Presets:** Includes *Flat*, *Bass Boost*, *Vocal Clarity*, *Late Night*, and *Loudness*, or define your own curves in YAML.
* **Visual Card Editor:** Auto-discovers your device prefix by picking any single EQ band entity in the UI.

## Screenshots

Default graph preview (click to open the fader popover):

![TAS58xx EQ card showing the frequency response graph](docs/screenshots/faders-and-chart.png)

Legacy inline layout with always-visible faders (`layout: inline`):

![TAS58xx EQ card showing the band faders](docs/screenshots/faders-only.png)

---

## Installation

### Option 1: HACS (Recommended)

1. Open **HACS** in Home Assistant.
2. Go to **Frontend** → click the **⋮** menu (top right) → **Custom repositories**.
3. Add the repository URL:
   ```text
   https://github.com/narthollis/tas58xx-eq-card
   ```
4. Select **Dashboard** (or **Lovelace**) as the category and click **Add**.
5. Find **TAS58xx Graphic EQ Card** in HACS, click **Download**, and reload your browser when prompted.

### Option 2: Manual Installation

1. Download `tas58xx-eq-card.js` from the [latest GitHub Release](https://github.com/narthollis/tas58xx-eq-card/releases).
2. Copy it into your Home Assistant `/config/www/` directory.
3. Go to **Settings → Dashboards → ⋮ (top right) → Resources → Add Resource**:
   * **URL:** `/local/tas58xx-eq-card.js`
   * **Resource type:** `JavaScript Module`

---

## Quick Start & Examples

You can configure the card entirely through the **Visual Card Editor** when adding it to a dashboard, or paste one of the YAML configurations below.

### 1. Standard 15-Band Stereo (Esparagus Louder / Louder Pro)

```yaml
type: custom:tas58xx-eq-card
title: Living Room Louder EQ
device_prefix: number.louder_eq_gain_
bypass_entity: switch.louder_eq
```

### 2. 30-Band Bi-Amp / Dual-Mono (Esparagus Louder Pro)

When `left_prefix` and `right_prefix` are provided, the header displays a **L / R / Link** toggle so you can shape each channel independently or adjust both in lockstep:

```yaml
type: custom:tas58xx-eq-card
title: Louder Pro Active 2-Way EQ
left_prefix: number.louder_pro_left_eq_gain_
right_prefix: number.louder_pro_right_eq_gain_
bypass_entity: switch.louder_pro_eq
```

### 3. Custom Presets & Biquad Tuning

Presets accept either an **ordered array** of dB values (lowest to highest frequency) or a **frequency map** (`{ Hz: dB }`):

```yaml
type: custom:tas58xx-eq-card
title: Studio Monitors
device_prefix: number.louder_pro_eq_gain_
bypass_entity: switch.louder_pro_eq
curve_mode: biquad
q_factor: 1.41
min: -15
max: 15
step: 0.5
presets:
  - name: Flat
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  - name: Bookshelf Warmth
    gains: [3.5, 3, 2, 1, 0, -0.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2, 1.5]
  - name: 80Hz Sub Roll-Off
    gains:
      25: -15
      40: -12
      63: -6
      100: -1.5
```

### 4. Manual Band Mapping (Non-TAS58xx Entities)

If your DSP integration uses custom entity names that do not share a common prefix, pass an explicit `bands` list:

```yaml
type: custom:tas58xx-eq-card
title: Custom DSP EQ
bands:
  - entity: number.dsp_sub_bass
    freq: 40
    label: "40"
  - entity: number.dsp_midrange
    freq: 1000
    label: "1k"
  - entity: number.dsp_treble
    freq: 10000
    label: "10k"
```

---

## Configuration Options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `type` | `string` | **Required** | Must be `custom:tas58xx-eq-card`. |
| `device_prefix` | `string` | — | Entity prefix for 15-band stereo mode (e.g. `number.louder_eq_gain_`). |
| `left_prefix` | `string` | — | Left channel entity prefix for 30-band bi-amp mode. |
| `right_prefix` | `string` | — | Right channel entity prefix for 30-band bi-amp mode. |
| `bands` | `list` | — | Explicit list of `{ entity, freq, label }` objects. Cannot be combined with any prefix option. |
| `title` | `string` | `TAS58xx Graphic EQ` | Card header title. |
| `bypass_entity` | `string` | — | Optional `switch` entity to toggle hardware DSP EQ on/off. |
| `invert_bypass` | `boolean` | `false` | Set `true` if `on` on `bypass_entity` means EQ is bypassed. |
| `layout` | `string` | `popover` | `popover` shows the graph and opens faders in a popover on click; `inline` shows always-visible faders. |
| `popover_curve` | `boolean` | `true` | In `popover` layout, include a live-updating chart inside the popover. |
| `show_curve` | `boolean` | `false` | In `inline` layout, show the interactive frequency response chart above the sliders. |
| `curve_mode` | `string` | `biquad` | `biquad` (summed peaking filter response) or `spline` (direct curve). |
| `q_factor` | `number` | `1.41` | Filter Q-factor used when `curve_mode` is `biquad`. |
| `min` | `number` | `-15` | Minimum gain in dB. |
| `max` | `number` | `15` | Maximum gain in dB. |
| `step` | `number` | `0.5` | Slider and drag step increment in dB. |
| `presets` | `list` | Built-in list | Custom list of `{ name, gains }` objects. |

> **Chart axis note:** The frequency response chart keeps each control node aligned with its fader column. For the standard 15-band layout this closely resembles a log-frequency axis; with sparse or irregular manual `bands`, horizontal spacing follows band order rather than a strict log-frequency scale.

---

## ESPHome `tas58xx` Reference

To expose the 15-band EQ entities expected by this card, ensure your Esparagus Louder / Louder Pro ESPHome YAML includes the `tas58xx` audio DAC/amp component and its EQ `number` platform entities:

```yaml
tas58xx:
  id: amp_dac
  # ... your I2C and I2S pins

number:
  - platform: tas58xx
    tas58xx_id: amp_dac
    eq_gain_25hz:
      name: "EQ Gain 25Hz"
    # ... remaining bands up to 16000Hz

switch:
  - platform: tas58xx
    tas58xx_id: amp_dac
    enable_eq:
      name: "EQ"
```

---

## Development

```bash
npm install
npm run watch   # Rebuilds dist/tas58xx-eq-card.js on file changes
npm run build   # Produces minified production bundle
```

## License

MIT

## Project Origin & Transparency

This repository was originally scaffolded from an AI chat session (Gemini) and is actively reviewed, refactored, and maintained with AI-assisted workflows.
Because of that do not assume all existing edge cases have been tested against live hardware.

