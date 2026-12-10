import { describe, expect, it } from 'vitest';
import { applyDeviceTransition, emptyCharacterDevices, formatCharacterDevicesForPrompt, revertTurnInventory } from './deviceInventory';
import { validateAndApplyTurnEvents } from './automaticTurnInventory';
import { applyLaptopSetup, emptyMail, emptyNightshift, laptopSlice, stripLaptopTurn, type MailData, type NightshiftData } from './laptopData';

function laptopDev(nightshift = false) {
  let dev = applyDeviceTransition(emptyCharacterDevices(), { type: 'acquire-device', device: 'laptop', label: 'ThinkPad' }).state;
  if (nightshift) dev = applyDeviceTransition(dev, { type: 'grant-nightshift', reason: 'test' }).state;
  return dev;
}

describe('laptop and the story', () => {
  it('delivers story mail and ghost-coin, shows them in the prompt, and removes them when the turn is undone', () => {
    const start = laptopDev(true);
    const after = validateAndApplyTurnEvents(start, 't1', [
      { type: 'laptop-mail', from: 'Rio', subject: 'Dock at 8', body: 'Bring the case.', source: 'llm', confidence: 'high' },
      { type: 'ghost-coin', amount: 120, reason: 'Courier fee', source: 'llm', confidence: 'high' },
      { type: 'nightshift-dm', from: '@kite', body: 'Package moved.', source: 'llm', confidence: 'high' },
    ]);
    const prompt = formatCharacterDevicesForPrompt('Sam', after);
    expect(prompt).toContain('from Rio "Dock at 8"');
    expect(prompt).toContain('120 GHOST');
    expect(prompt).toContain('@kite');

    const undone = revertTurnInventory(after, 't1');
    expect(laptopSlice<MailData>(undone.laptopApps, 'mail', emptyMail).messages).toHaveLength(0);
    const ns = laptopSlice<NightshiftData>(undone.laptopApps, 'nightshift', emptyNightshift);
    expect(ns.wallet).toEqual({ balance: 0, tx: [] });
    expect(ns.dms).toHaveLength(0);
  });

  it('ignores Nightshift events without access and laptop events without a laptop', () => {
    const noNightshift = validateAndApplyTurnEvents(laptopDev(false), 't1', [{ type: 'ghost-coin', amount: 50, source: 'llm' }]);
    expect(noNightshift.laptopApps.nightshift).toBeUndefined();
    const noLaptop = validateAndApplyTurnEvents(emptyCharacterDevices(), 't1', [{ type: 'laptop-mail', from: 'a', subject: 'b', body: 'c', source: 'llm' }]);
    expect(noLaptop.laptopApps.mail).toBeUndefined();
  });

  it('keeps what the player wrote when a turn is stripped, and never pays out more than the balance', () => {
    const apps = { mail: { messages: [{ id: 'mine', from: 'me', subject: 's', body: 'b', read: true, folder: 'sent' }] } };
    expect(stripLaptopTurn(apps, 't9')).toEqual(apps);
    const paid = validateAndApplyTurnEvents(laptopDev(true), 't1', [{ type: 'ghost-coin', amount: -40, source: 'llm' }]);
    expect(paid.laptopApps.nightshift).toBeUndefined();
  });

  it('adds starter content from the setup reply next to existing content', () => {
    const apps = applyLaptopSetup({ mail: { messages: [{ id: 'old', from: 'x', subject: 'y', body: 'z', read: true, folder: 'inbox' }] } }, {
      mail: [{ from: 'Ana', subject: 'Hi', body: 'See you.' }, { from: 'no body' }],
      docs: [{ title: 'plan.txt', body: 'Step 1' }],
      bookmarks: [{ url: 'news.local', title: 'News' }],
      nightshift: { contacts: [{ handle: '@kite', message: 'You up?' }], archive: [{ title: 'Ledger', body: '...', vault: true }], balance: 75 },
    });
    expect(laptopSlice<MailData>(apps, 'mail', emptyMail).messages.map((message) => message.id === 'old' ? 'old' : message.from)).toEqual(['old', 'Ana']);
    const ns = laptopSlice<NightshiftData>(apps, 'nightshift', emptyNightshift);
    expect(ns.dms[0].contact).toBe('kite');
    expect(ns.archive[0].vault).toBe(true);
    expect(ns.wallet.balance).toBe(75);
  });
});
