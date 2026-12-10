import { useState } from 'react';
import { DeviceScreenWrap } from './DeviceDisplayOverlay';
import { resolveDeviceAccess } from '../devices/deviceInventory';
import { NightshiftPanel } from './laptop/NightshiftPanel';
import { BrowserApp, CalendarApp, DocsApp, MailApp } from './laptop/LaptopAppsCore';
import { FilesApp, NotesApp, PhotosApp, SettingsApp, laptopWallpaper } from './laptop/LaptopAppsMedia';
import { LaptopClock } from './laptop/laptopWidgets';
import {
  laptopAppMeta,
  type LaptopAppId,
  type LaptopContext,
} from './laptop/laptopFramework';

type LaptopPanelProps = {
  ctx: LaptopContext;
};

/**
 * Standalone laptop device: its own desktop, apps, and power/lock state.
 * It shares no code or state with the phone beyond the inventory store.
 */
export function LaptopPanel({ ctx }: LaptopPanelProps) {
  const laptop = ctx.dev.devices.laptop;
  const [openApp, setOpenApp] = useState<LaptopAppId | null>(null);
  const [nightshiftOpen, setNightshiftOpen] = useState(false);
  const unlocked = ctx.dev.nightshift.unlocked;

  const access = resolveDeviceAccess(ctx.dev, 'laptop');

  if (!access.ok) {
    return (
      <div className="laptop laptop-off">
        <p className="laptop-muted">{ctx.characterName}&apos;s Laptop</p>
        <h3>No laptop available</h3>
        <p>{access.reason}</p>
        <button type="button" className="laptop-primary" onClick={ctx.onOpenInventory}>
          Open inventory
        </button>
      </div>
    );
  }

  if (laptop.power !== 'on') {
    return (
      <div className="laptop laptop-off">
        <p>{laptop.label} is {laptop.power === 'dead' ? 'out of battery' : 'powered off'}.</p>
        <button type="button" onClick={ctx.onOpenInventory}>Open inventory</button>
      </div>
    );
  }

  if (laptop.locked) {
    return (
      <div className="laptop laptop-locked">
        <p className="laptop-muted"><LaptopClock ctx={ctx} /></p>
        <h3>{laptop.label} is locked</h3>
        <button
          type="button"
          className="laptop-primary"
          onClick={() => ctx.onTransition({ type: 'set-device-lock', device: 'laptop', locked: false })}
        >
          Unlock
        </button>
      </div>
    );
  }

  const closeAll = () => {
    setOpenApp(null);
    setNightshiftOpen(false);
  };

  return (
    <DeviceScreenWrap display={laptop.display} overlayLabel={`${laptop.label} display: ${laptop.display}`}>
      <div className="laptop" style={{ background: laptopWallpaper(ctx) }}>
        <div className="laptop-topbar">
          <span>{laptop.label}</span>
          <LaptopClock ctx={ctx} />
        </div>
        {nightshiftOpen ? (
          <div className="laptop-window">
            <div className="laptop-window-bar">
              <strong>Nightshift OS</strong>
              <button type="button" onClick={closeAll} aria-label="Close Nightshift">×</button>
            </div>
            <NightshiftPanel ctx={ctx} />
          </div>
        ) : openApp ? (
          <div className="laptop-window">
            <div className="laptop-window-bar">
              <strong>{laptopAppMeta.find((app) => app.id === openApp)?.title ?? openApp}</strong>
              <button type="button" onClick={closeAll} aria-label="Close app">×</button>
            </div>
            {openApp === 'browser' && <BrowserApp ctx={ctx} />}
            {openApp === 'mail' && <MailApp ctx={ctx} />}
            {openApp === 'calendar' && <CalendarApp ctx={ctx} />}
            {openApp === 'docs' && <DocsApp ctx={ctx} />}
            {openApp === 'files' && <FilesApp ctx={ctx} />}
            {openApp === 'photos' && <PhotosApp ctx={ctx} />}
            {openApp === 'notes' && <NotesApp ctx={ctx} />}
            {openApp === 'settings' && <SettingsApp ctx={ctx} />}
          </div>
        ) : (
          <div className="laptop-desktop">
            {laptopAppMeta.map((app) => (
              <button
                key={app.id}
                type="button"
                className="laptop-icon"
                onClick={() => setOpenApp(app.id)}
              >
                <span className="laptop-icon-glyph" aria-hidden="true">{app.icon}</span>
                <span className="laptop-icon-label">{app.title}</span>
              </button>
            ))}
            <button
              type="button"
              className={`laptop-icon${unlocked ? ' laptop-icon-nightshift' : ''}`}
              onClick={() => setNightshiftOpen(true)}
              title={unlocked ? 'Nightshift OS' : 'Nightshift OS (locked)'}
            >
              <span className="laptop-icon-glyph" aria-hidden="true">◐</span>
              <span className="laptop-icon-label">Nightshift{unlocked ? '' : ' 🔒'}</span>
            </button>
          </div>
        )}
        <div className="laptop-taskbar">
          <button type="button" onClick={closeAll} aria-label="Desktop">▦</button>
          <span className="laptop-taskbar-app">
            {nightshiftOpen ? 'Nightshift OS' : openApp ? laptopAppMeta.find((app) => app.id === openApp)?.title : 'Desktop'}
          </span>
          <button type="button" onClick={ctx.onOpenInventory} title="Open inventory">▤</button>
        </div>
      </div>
    </DeviceScreenWrap>
  );
}
