import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeAssistant } from 'custom-card-helpers';
import '../src/tas58xx-eq-card-editor';
import { Tas58xxEqCardEditor } from '../src/tas58xx-eq-card-editor';

function makeHass(): HomeAssistant {
  return { states: {} } as unknown as HomeAssistant;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Tas58xxEqCardEditor', () => {
  it('preserves draft prefixes when toggling between Stereo and Bi-Amp modes', async () => {
    const editor = document.createElement('tas58xx-eq-card-editor') as Tas58xxEqCardEditor;
    document.body.appendChild(editor);

    const onChange = vi.fn();
    editor.addEventListener('config-changed', (e: Event) => {
      onChange((e as CustomEvent).detail.config);
    });

    editor.hass = makeHass();
    editor.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.louder_eq_gain_',
    });
    await editor.updateComplete;

    const buttons = Array.from(editor.shadowRoot!.querySelectorAll('.segmented button'));
    const stereoBtn = buttons[0] as HTMLButtonElement;
    const biAmpBtn = buttons[1] as HTMLButtonElement;

    biAmpBtn.click();
    await editor.updateComplete;
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
    });

    stereoBtn.click();
    await editor.updateComplete;
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.louder_eq_gain_',
    });
  });

  it('toggles show_curve and omits the key when disabled', async () => {
    const editor = document.createElement('tas58xx-eq-card-editor') as Tas58xxEqCardEditor;
    document.body.appendChild(editor);

    const onChange = vi.fn();
    editor.addEventListener('config-changed', (e: Event) => {
      onChange((e as CustomEvent).detail.config);
    });

    editor.hass = makeHass();
    editor.setConfig({ type: 'custom:tas58xx-eq-card', layout: 'inline' });
    await editor.updateComplete;

    const toggle = editor.shadowRoot!.querySelector('ha-switch') as HTMLElement & {
      checked: boolean;
    };
    expect(toggle.checked).toBe(false);

    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
      layout: 'inline',
      show_curve: true,
    });

    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
      layout: 'inline',
    });
  });

  it('defaults to popover layout and omits the key when toggling back', async () => {
    const editor = document.createElement('tas58xx-eq-card-editor') as Tas58xxEqCardEditor;
    document.body.appendChild(editor);

    const onChange = vi.fn();
    editor.addEventListener('config-changed', (e: Event) => {
      onChange((e as CustomEvent).detail.config);
    });

    editor.hass = makeHass();
    editor.setConfig({ type: 'custom:tas58xx-eq-card' });
    await editor.updateComplete;

    const layoutButtons = Array.from(
      editor.shadowRoot!.querySelectorAll('.segmented button')
    ) as HTMLButtonElement[];
    const inlineBtn = layoutButtons.find((b) => b.textContent?.trim() === 'Inline Faders')!;
    const popoverBtn = layoutButtons.find((b) => b.textContent?.trim() === 'Graph + Popover')!;
    expect(inlineBtn.classList.contains('active')).toBe(false);
    expect(popoverBtn.classList.contains('active')).toBe(true);

    inlineBtn.click();
    await editor.updateComplete;
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
      layout: 'inline',
    });

    popoverBtn.click();
    await editor.updateComplete;
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'custom:tas58xx-eq-card',
    });
  });

  it('shows manual bands override notice and ignores invalid q_factor/step or unchanged select', async () => {
    const editor = document.createElement('tas58xx-eq-card-editor') as Tas58xxEqCardEditor;
    document.body.appendChild(editor);

    const onChange = vi.fn();
    editor.addEventListener('config-changed', onChange);

    editor.hass = makeHass();
    editor.setConfig({
      type: 'custom:tas58xx-eq-card',
      curve_mode: 'biquad',
      bands: [{ entity: 'number.sub', freq: 40 }],
    });
    await editor.updateComplete;

    const notice = editor.shadowRoot!.querySelector('.notice');
    expect(notice?.textContent).toContain('Manual');
    expect(notice?.textContent).toContain('(1)');

    // Firing @selected with the already-active curve_mode should not emit config-changed
    const select = editor.shadowRoot!.querySelector('ha-select') as HTMLElement & { value: string };
    select.value = 'biquad';
    select.dispatchEvent(new CustomEvent('selected'));
    expect(onChange).not.toHaveBeenCalled();

    // Invalid q_factor <= 0 should be ignored
    const qField = Array.from(editor.shadowRoot!.querySelectorAll('ha-textfield')).find(
      (el) => el.getAttribute('label') === 'Q Factor (Biquad Width)'
    ) as HTMLElement & { value: string };
    qField.value = '0';
    qField.dispatchEvent(new Event('input'));
    expect(onChange).not.toHaveBeenCalled();

    // Valid q_factor > 0 emits update
    qField.value = '2.5';
    qField.dispatchEvent(new Event('input'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((onChange.mock.calls[0][0] as CustomEvent).detail.config.q_factor).toBe(2.5);
  });
});
