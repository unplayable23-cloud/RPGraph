import { useEffect, useRef } from 'react';
import type { CharacterDevices, DeviceTransition } from '../../devices/deviceInventory';
import { laptopSlice, localDateKey } from '../../devices/laptopData';
import type { ChatImageAttachment, RpAppointment, RpDateTimeFormat, RpWeekdayLanguage } from '../../types';

export type LaptopContext = {
  characterId: string;
  characterName: string;
  /** Description, personality and speech style, for content the model writes. */
  characterInfo: string;
  dev: CharacterDevices;
  /** Applies a validated transition; returns the user-facing error, if any. */
  onTransition: (action: DeviceTransition) => string | null;
  onOpenInventory: () => void;
  /** Latest RP date-time ("YYYY-MM-DDTHH:MM"); the real clock is used without it. */
  rpDateTime?: string;
  rpDateTimeFormat: RpDateTimeFormat;
  rpWeekdayLanguage: RpWeekdayLanguage;
  /** One fast model call; absent when no text connection is set up. */
  complete?: (label: string, prompt: string) => Promise<string>;
  /** Writes one browser page with the model chosen for the Laptop Browser. */
  writeWebPage?: (prompt: string) => Promise<string>;
  /** The character's Storybook gallery (the same images as the phone Gallery). */
  galleryImages: ChatImageAttachment[];
  rpEvents: RpAppointment[];
  onAddRpEvent?: (title: string, scheduledAt: string) => void;
  onCancelRpEvent?: (eventId: string) => void;
};

export type LaptopAppId = 'browser' | 'mail' | 'calendar' | 'docs' | 'files' | 'photos' | 'notes' | 'settings';

export const laptopAppMeta: { id: LaptopAppId; title: string; icon: string }[] = [
  { id: 'browser', title: 'Browser', icon: '◉' },
  { id: 'mail', title: 'Mail', icon: '✉' },
  { id: 'calendar', title: 'Calendar', icon: '☷' },
  { id: 'docs', title: 'Documents', icon: '✎' },
  { id: 'files', title: 'Files', icon: '▤' },
  { id: 'photos', title: 'Photos', icon: '▣' },
  { id: 'notes', title: 'Notes', icon: '✐' },
  { id: 'settings', title: 'Settings', icon: '⚙' },
];

/**
 * One app's slice of laptopApps. `update` builds on the newest data it has seen,
 * so several quick updates (or a buffered field saving after another) never undo each other.
 */
export function useLaptopAppData<T extends object>(ctx: LaptopContext, app: string, empty: () => T): [T, (change: (current: T) => T) => void] {
  const data = laptopSlice(ctx.dev.laptopApps, app, empty);
  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
  });
  const update = (change: (current: T) => T) => {
    const next = change(latest.current);
    latest.current = next;
    ctx.onTransition({ type: 'set-laptop-app', app, data: next });
  };
  return [data, update];
}

export function localDateTime(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${localDateKey(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** "Today" on the laptop: the RP date when the story tracks time, otherwise the local date. */
export function laptopToday(ctx: LaptopContext): string {
  return /^\d{4}-\d{2}-\d{2}/.test(ctx.rpDateTime ?? '') ? ctx.rpDateTime!.slice(0, 10) : localDateKey();
}

