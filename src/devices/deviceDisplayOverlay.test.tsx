import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeviceDisplayOverlay, DeviceScreenWrap } from '../components/DeviceDisplayOverlay';
import type { DisplayCondition } from './deviceInventory';

const conditions: DisplayCondition[] = [
  'normal',
  'scratched',
  'cracked',
  'shattered',
  'dead-pixels',
  'flickering',
  'black',
];

describe('DeviceDisplayOverlay', () => {
  it('renders nothing for a normal display', () => {
    expect(renderToStaticMarkup(<DeviceDisplayOverlay display="normal" label="Phone display: normal" />)).toBe('');
  });

  it('renders a labelled, non-interactive overlay for every damage state', () => {
    for (const display of conditions) {
      if (display === 'normal') continue;
      const html = renderToStaticMarkup(<DeviceDisplayOverlay display={display} label={`Phone display: ${display}`} />);
      expect(html).toContain(`is-${display}`);
      expect(html).toContain(`Phone display: ${display}`);
    }
  });

  it('draws crack geometry for cracked and shattered displays only', () => {
    expect(renderToStaticMarkup(<DeviceDisplayOverlay display="cracked" label="x" />)).toContain('<svg');
    expect(renderToStaticMarkup(<DeviceDisplayOverlay display="shattered" label="x" />)).toContain('<svg');
    expect(renderToStaticMarkup(<DeviceDisplayOverlay display="scratched" label="x" />)).not.toContain('<svg');
  });

  it('DeviceScreenWrap passes children through unchanged with a normal display', () => {
    const html = renderToStaticMarkup(
      <DeviceScreenWrap display="normal" overlayLabel="Phone display: normal">
        <section>phone-app</section>
      </DeviceScreenWrap>,
    );
    expect(html).toContain('phone-app');
    expect(html).not.toContain('display-condition-overlay');
  });
});
