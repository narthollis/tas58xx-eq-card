import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeAssistant } from 'custom-card-helpers';
import '../src/tas58xx-eq-card';
import { Tas58xxEqCard } from '../src/tas58xx-eq-card';

function makeHass(
  states: Record<string, string>,
  callService = vi.fn().mockResolvedValue(undefined)
): HomeAssistant {
  const hassStates: HomeAssistant['states'] = {};
  for (const [id, state] of Object.entries(states)) {
    hassStates[id] = {
      entity_id: id,
      state,
      attributes: {},
      last_changed: '',
      last_updated: '',
      context: { id: '', parent_id: null, user_id: null },
    };
  }
  return {
    states: hassStates,
    callService,
  } as unknown as HomeAssistant;
}

function makePointerEvent(type: string, clientY = 0): Event {
  if (typeof PointerEvent !== 'undefined') {
    return new PointerEvent(type, { bubbles: true, cancelable: true, clientY, pointerId: 1 });
  }
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  (ev as unknown as { pointerId: number }).pointerId = 1;
  return ev;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Tas58xxEqCard', () => {
  it('registers custom element and exposes sizing and stub config helpers', () => {
    expect(customElements.get('tas58xx-eq-card')).toBeDefined();

    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    expect(card.getCardSize()).toBe(4);
    expect(card.getGridOptions()).toEqual({
      columns: 12,
      min_columns: 6,
      rows: 3,
      min_rows: 3,
    });

    card.setConfig({ type: 'custom:tas58xx-eq-card', layout: 'inline' });
    expect(card.getCardSize()).toBe(7);
    expect(card.getGridOptions()).toEqual({
      columns: 12,
      min_columns: 6,
      rows: 6,
      min_rows: 5,
    });

    const hass = makeHass({
      'number.amp_eq_gain_25hz': '0',
      'number.amp_eq_gain_1khz': '2',
    });
    expect(Tas58xxEqCard.getStubConfig(hass)).toEqual({
      title: 'TAS58xx Graphic EQ',
      device_prefix: 'number.amp_eq_gain_',
      curve_mode: 'biquad',
    });
  });

  it('remains resilient on intermediate empty/partial configs and shows empty state', async () => {
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass({});
    card.setConfig({ type: 'custom:tas58xx-eq-card' });
    await card.updateComplete;

    expect(card.shadowRoot?.querySelector('.empty-state')?.textContent).toContain('Configure');

    card.setConfig({ type: 'custom:tas58xx-eq-card', left_prefix: 'number.left_' });
    await card.updateComplete;
    expect(card.shadowRoot?.querySelector('.empty-state')?.textContent).toContain(
      'Enter both'
    );
  });

  it('shows the graph by default and opens a popover with faders on click', async () => {
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass({ 'number.amp_eq_gain_100hz': '0' });
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
    });
    await card.updateComplete;

    const preview = card.shadowRoot!.querySelector('svg.curve.preview');
    expect(preview).not.toBeNull();
    expect(card.shadowRoot!.querySelectorAll('input[type="range"]').length).toBe(0);
    expect(card.shadowRoot!.querySelector('.popover')).toBeNull();

    preview!.dispatchEvent(new Event('click', { bubbles: true }));
    await card.updateComplete;

    expect(card.shadowRoot!.querySelector('.popover')).not.toBeNull();
    expect(card.shadowRoot!.querySelectorAll('.popover input[type="range"]').length).toBe(1);
    expect(card.shadowRoot!.querySelectorAll('.popover svg.curve').length).toBe(1);

    const closeBtn = card.shadowRoot!.querySelector<HTMLButtonElement>('.popover-close')!;
    closeBtn.click();
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.popover')).toBeNull();
  });

  it('can hide the live popover chart and supports legacy inline layout', async () => {
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass({ 'number.amp_eq_gain_100hz': '0' });
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      popover_curve: false,
    });
    await card.updateComplete;

    card.shadowRoot!.querySelector('svg.curve.preview')!.dispatchEvent(
      new Event('click', { bubbles: true })
    );
    await card.updateComplete;
    expect(card.shadowRoot!.querySelectorAll('.popover svg.curve').length).toBe(0);
    expect(card.shadowRoot!.querySelectorAll('.popover input[type="range"]').length).toBe(1);

    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      layout: 'inline',
    });
    await card.updateComplete;

    expect(card.shadowRoot!.querySelector('svg.curve')).toBeNull();
    expect(card.shadowRoot!.querySelectorAll('input[type="range"]').length).toBe(1);

    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      layout: 'inline',
      show_curve: true,
    });
    await card.updateComplete;

    expect(card.shadowRoot!.querySelector('svg.curve.interactive')).not.toBeNull();
  });

  it('skips redundant service calls when applying presets/flat and reconciles in willUpdate', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass(
      {
        'number.amp_eq_gain_25hz': '0',
        'number.amp_eq_gain_1khz': '4',
      },
      callService
    );
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      layout: 'inline',
    });
    await card.updateComplete;

    const flatBtn = Array.from(card.shadowRoot!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Flat'
    )!;
    flatBtn.click();
    await card.updateComplete;

    // 25hz was already 0, so only 1khz should be sent
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.amp_eq_gain_1khz',
      value: 0,
    });

    // Simulate HA converging to 0; _localValues should clear cleanly
    card.hass = makeHass(
      {
        'number.amp_eq_gain_25hz': '0',
        'number.amp_eq_gain_1khz': '0',
      },
      callService
    );
    await card.updateComplete;
    const sliders = card.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(sliders[1].value).toBe('0');
  });

  it('supports bi-amp L / R / Link mode and clears preset selection on channel switch', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass(
      {
        'number.left_25hz': '1',
        'number.right_25hz': '-2',
      },
      callService
    );
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      left_prefix: 'number.left_',
      right_prefix: 'number.right_',
      presets: [{ name: 'Sub', gains: [5] }],
    });
    await card.updateComplete;

    const select = card.shadowRoot!.querySelector<HTMLSelectElement>('select.preset-select')!;
    select.value = 'Sub';
    select.dispatchEvent(new Event('change'));
    await card.updateComplete;
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.left_25hz',
      value: 5,
    });

    // Switch to Link -> clears preset label and targets both L & R
    callService.mockClear();
    const linkBtn = Array.from(card.shadowRoot!.querySelectorAll('.ch-btn')).find(
      (b) => b.textContent?.trim() === 'Link'
    ) as HTMLButtonElement;
    linkBtn.click();
    await card.updateComplete;
    expect(select.value).toBe('');

    const flatBtn = Array.from(card.shadowRoot!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Flat'
    )!;
    flatBtn.click();
    expect(callService).toHaveBeenCalledTimes(2);
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.left_25hz',
      value: 0,
    });
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.right_25hz',
      value: 0,
    });
  });

  it('commits and clears drag state when pointer capture is lost', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass({ 'number.amp_eq_gain_100hz': '0' }, callService);
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      layout: 'inline',
      show_curve: true,
    });
    await card.updateComplete;

    const svgEl = card.shadowRoot!.querySelector<SVGSVGElement>('svg.curve')!;
    vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 600,
      bottom: 120,
      width: 600,
      height: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const node = svgEl.querySelector<SVGCircleElement>('circle.eq-node')!;
    node.dispatchEvent(makePointerEvent('pointerdown', 60));
    svgEl.dispatchEvent(makePointerEvent('pointermove', 0));
    node.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));

    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.amp_eq_gain_100hz',
      value: 15,
    });

    svgEl.dispatchEvent(makePointerEvent('pointerup', 0));
    expect(callService).toHaveBeenCalledTimes(1);
  });

  it('rolls back optimistic values when set_value rejects', async () => {
    const callService = vi.fn().mockRejectedValue(new Error('unavailable'));
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass({ 'number.amp_eq_gain_100hz': '4' }, callService);
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      layout: 'inline',
    });
    await card.updateComplete;

    const flatBtn = Array.from(card.shadowRoot!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Flat'
    )!;
    flatBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await card.updateComplete;

    let slider =
      card.shadowRoot!.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(slider.value).toBe('4');
    expect(card.shadowRoot!.querySelector('.db')?.textContent?.trim()).toBe('+4');

    callService.mockClear();
    slider.value = '6';
    slider.dispatchEvent(new Event('input'));
    await card.updateComplete;
    slider.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await card.updateComplete;

    slider = card.shadowRoot!.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(slider.value).toBe('4');
    expect(card.shadowRoot!.querySelector('.db')?.textContent?.trim()).toBe('+4');
  });

  it('rejects configs that combine explicit bands with entity prefixes', () => {
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    const bands = [{ entity: 'number.custom_sub', freq: 40 }];

    expect(() =>
      card.setConfig({
        type: 'custom:tas58xx-eq-card',
        bands,
        device_prefix: 'number.eq_gain_',
      })
    ).toThrow(/not both/);

    expect(() =>
      card.setConfig({
        type: 'custom:tas58xx-eq-card',
        bands,
        left_prefix: 'number.left_eq_gain_',
        right_prefix: 'number.right_eq_gain_',
      })
    ).toThrow(/not both/);
  });

  it('pairs Link-mode targets by frequency when channel band sets differ', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass(
      {
        'number.left_eq_gain_25hz': '0',
        'number.left_eq_gain_1khz': '0',
        'number.right_eq_gain_1khz': '0',
        'number.right_eq_gain_2khz': '0',
      },
      callService
    );
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      left_prefix: 'number.left_eq_gain_',
      right_prefix: 'number.right_eq_gain_',
      presets: [{ name: 'Mismatch', gains: [5, 7] }],
    });
    await card.updateComplete;

    const linkBtn = Array.from(card.shadowRoot!.querySelectorAll('.ch-btn')).find(
      (b) => b.textContent?.trim() === 'Link'
    ) as HTMLButtonElement;
    linkBtn.click();
    await card.updateComplete;

    const select = card.shadowRoot!.querySelector<HTMLSelectElement>('select.preset-select')!;
    select.value = 'Mismatch';
    select.dispatchEvent(new Event('change'));
    await card.updateComplete;

    expect(callService).toHaveBeenCalledTimes(3);
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.left_eq_gain_25hz',
      value: 5,
    });
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.left_eq_gain_1khz',
      value: 7,
    });
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.right_eq_gain_1khz',
      value: 7,
    });
    expect(callService).not.toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.right_eq_gain_2khz',
      value: 7,
    });
  });

  it('commits SVG node drag on pointerup only when moved, and handles bypass inversion', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    const card = document.createElement('tas58xx-eq-card') as Tas58xxEqCard;
    document.body.appendChild(card);

    card.hass = makeHass(
      {
        'number.amp_eq_gain_100hz': '0',
        'switch.amp_eq': 'on',
      },
      callService
    );
    card.setConfig({
      type: 'custom:tas58xx-eq-card',
      device_prefix: 'number.amp_eq_gain_',
      bypass_entity: 'switch.amp_eq',
      invert_bypass: true,
      layout: 'inline',
      show_curve: true,
    });
    await card.updateComplete;

    // invert_bypass: true + switch 'on' => BYPASS (dimmed)
    expect(card.shadowRoot!.querySelector('.btn.bypass')?.textContent?.trim()).toBe('BYPASS');
    expect(card.shadowRoot!.querySelector('.card-content')?.classList.contains('dimmed')).toBe(
      true
    );

    const svgEl = card.shadowRoot!.querySelector<SVGSVGElement>('svg.curve')!;
    vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 600,
      bottom: 120,
      width: 600,
      height: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const node = svgEl.querySelector<SVGCircleElement>('circle.eq-node')!;

    // Stationary click should not trigger set_value
    node.dispatchEvent(makePointerEvent('pointerdown', 60));
    svgEl.dispatchEvent(makePointerEvent('pointerup', 60));
    expect(callService).not.toHaveBeenCalled();

    // Dragging to top (clientY = 0 -> max = +15 dB) commits once on pointerup
    node.dispatchEvent(makePointerEvent('pointerdown', 60));
    svgEl.dispatchEvent(makePointerEvent('pointermove', 0));
    svgEl.dispatchEvent(makePointerEvent('pointerup', 0));
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith('number', 'set_value', {
      entity_id: 'number.amp_eq_gain_100hz',
      value: 15,
    });
  });
});
