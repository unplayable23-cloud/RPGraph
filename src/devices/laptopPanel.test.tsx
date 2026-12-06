import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LaptopPanel } from '../components/LaptopPanel';
import { applyDeviceTransition, emptyCharacterDevices } from './deviceInventory';
import type { LaptopContext } from '../components/laptop/laptopFramework';

function ctxFor(characterName: string, mutate: (dev: ReturnType<typeof emptyCharacterDevices>) => ReturnType<typeof emptyCharacterDevices>): LaptopContext {
  return {
    characterId: 'sam',
    characterName,
    dev: mutate(emptyCharacterDevices()),
    onTransition: () => null,
    onOpenInventory: () => {},
  };
}

describe('LaptopPanel shell', () => {
  it('shows the desktop with all apps and Nightshift for an available laptop', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    const html = renderToStaticMarkup(<LaptopPanel ctx={ctxFor('Sam', () => dev)} />);
    for (const label of ['Browser', 'Mail', 'Calendar', 'Documents', 'Files', 'Photos', 'Notes', 'Settings', 'Nightshift']) {
      expect(html).toContain(label);
    }
  });

  it('shows a lock screen when locked, an unestablished screen when unowned, and an off screen when powered off', () => {
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-ownership', device: 'laptop', ownership: 'owned' }).state;
    dev = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'on' }).state;
    const locked = applyDeviceTransition(dev, { type: 'set-device-lock', device: 'laptop', locked: true }).state;
    expect(renderToStaticMarkup(<LaptopPanel ctx={ctxFor('Sam', () => locked)} />)).toContain('is locked');
    expect(renderToStaticMarkup(<LaptopPanel ctx={ctxFor('Sam', (d) => d)} />)).toContain('No laptop available');
    const poweredOff = applyDeviceTransition(dev, { type: 'set-device-power', device: 'laptop', power: 'off' }).state;
    expect(renderToStaticMarkup(<LaptopPanel ctx={ctxFor('Sam', () => poweredOff)} />)).toContain('powered off');
  });
});
