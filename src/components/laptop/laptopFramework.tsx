import { useEffect } from 'react';
import type { CharacterDevices, DeviceTransition } from '../../devices/deviceInventory';

export type LaptopContext = {
  characterId: string;
  characterName: string;
  dev: CharacterDevices;
  /** Applies a validated transition; returns the user-facing error, if any. */
  onTransition: (action: DeviceTransition) => string | null;
  onOpenInventory: () => void;
};

export type LaptopAppId =
  | 'browser'
  | 'mail'
  | 'calendar'
  | 'docs'
  | 'files'
  | 'photos'
  | 'notes'
  | 'settings';

export const laptopAppMeta: { id: LaptopAppId; title: string; icon: string }[] = [
  { id: 'browser', title: 'Browser', icon: '\u25C9' },
  { id: 'mail', title: 'Mail', icon: '\u2709' },
  { id: 'calendar', title: 'Calendar', icon: '\u2637' },
  { id: 'docs', title: 'Documents', icon: '\u270E' },
  { id: 'files', title: 'Files', icon: '\u25A4' },
  { id: 'photos', title: 'Photos', icon: '\u25A3' },
  { id: 'notes', title: 'Notes', icon: '✐' },
  { id: 'settings', title: 'Settings', icon: '\u2699' },
];

export function useLaptopAppData<T>(ctx: LaptopContext, app: string, seed: () => T): [T, (data: T) => void] {
  const raw = ctx.dev.laptopApps[app];
  const has = raw !== undefined && raw !== null && typeof raw === 'object';
  useEffect(() => {
    if (!has) {
      ctx.onTransition({ type: 'set-laptop-app', app, data: seed() as unknown as Record<string, unknown> });
    }
    // Seed once per missing slice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has, app]);
  const set = (data: T) => {
    ctx.onTransition({ type: 'set-laptop-app', app, data: data as unknown as Record<string, unknown> });
  };
  return [has ? (raw as T) : seed(), set];
}

export function formatLaptopTime(date = new Date()): string {
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}
