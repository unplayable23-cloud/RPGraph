import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  pendingPhoneBanners,
  phoneBannerAppLabels,
  type PhoneBanner,
  type PhoneBannerApp,
} from '../chat/phoneBanners';

/** A banner that nobody touches closes itself and stays unread. */
const phoneBannerDurationMs = 10000;
/** Simultaneous events drop in one after another so each can be read on its own. */
const phoneBannerStaggerMs = 3000;
const maxVisiblePhoneBanners = 3;

type PhoneNotificationBannersProps = {
  /** Unread events of the viewed phone owner. */
  banners: PhoneBanner[];
  /** Viewed phone owner; switching to another owner announces their latest round. */
  ownerId: string;
  latestMessageId: number;
  /** Id of the last message before the latest turn. */
  latestRoundBaselineMessageId: number;
  onOpen: (banner: PhoneBanner) => void;
};

const iconStroke = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const appIcons: Record<PhoneBannerApp, ReactNode> = {
  whatsup: (
    <svg {...iconStroke} strokeWidth="2">
      <path d="M18.8 5.2A8.9 8.9 0 0 0 4.7 15.9L3.4 20.4l4.7-1.2A8.9 8.9 0 1 0 18.8 5.2Z" />
      <circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="12.2" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.4" cy="12" r="1" fill="currentColor" stroke="none" />
    </svg>
  ),
  banking: (
    <svg {...iconStroke} strokeWidth="1.8">
      <path d="M3 9.5 12 4.5l9 5" />
      <path d="M4.5 9.5h15" />
      <path d="M6.5 12v6M12 12v6M17.5 12v6" />
      <path d="M4 20.5h16" />
      <circle cx="18.4" cy="5.4" r="1.7" fill="#ffd166" stroke="none" />
    </svg>
  ),
  fotogram: (
    <svg {...iconStroke} strokeWidth="1.8">
      <path d="M4 9.5V6.8A2.8 2.8 0 0 1 6.8 4h2.7M14.5 4h2.7A2.8 2.8 0 0 1 20 6.8v2.7M20 14.5v2.7a2.8 2.8 0 0 1-2.8 2.8h-2.7M9.5 20H6.8A2.8 2.8 0 0 1 4 17.2v-2.7" />
      <circle cx="12" cy="12" r="3.6" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </svg>
  ),
  onlyfriends: (
    <svg {...iconStroke} strokeWidth="1.8">
      <circle cx="9.3" cy="12" r="4.6" />
      <circle cx="14.7" cy="12" r="4.6" />
      <path d="M12 15.4c-1.1-1.2-1.9-2.1-1.9-3a1.65 1.65 0 0 1 3.8 0c0 .9-.8 1.8-1.9 3Z" fill="currentColor" stroke="none" />
    </svg>
  ),
  matchme: (
    <svg {...iconStroke} strokeWidth="1.8">
      <path d="M19 13.5c1.2-1.3 1.8-2.7 1.8-3.9A4.1 4.1 0 0 0 12 6.9a4.1 4.1 0 0 0-8.8 2.7c0 1.2.6 2.6 1.8 3.9l7 6.8Z" />
      <path d="M4.5 12.3h3.4l1.1-2 1.7 3.8 1.1-1.8h3.7" />
    </svg>
  ),
  notes: (
    <svg {...iconStroke} strokeWidth="1.8">
      <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
      <path d="M14 3.5V8h4" />
      <path d="m9.3 15.7 4.6-4.6 2 2-4.6 4.6-2.5.7Z" />
    </svg>
  ),
  ai: (
    <svg {...iconStroke} strokeWidth="1.8">
      <path d="M4.5 5.5h15a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9.5L6 20.5V16.5h-.5a1 1 0 0 1-1-1v-8a2 2 0 0 1 2-2Z" />
      <path d="M12 8.2c.3 1.5.9 2.1 2.4 2.4-1.5.3-2.1.9-2.4 2.4-.3-1.5-.9-2.1-2.4-2.4 1.5-.3 2.1-.9 2.4-2.4Z" fill="currentColor" stroke="none" />
    </svg>
  ),
};

const appIconClassNames: Record<PhoneBannerApp, string> = {
  whatsup: 'phone-whatsup-icon',
  banking: 'phone-banking-icon',
  fotogram: 'phone-fotogram-icon',
  onlyfriends: 'phone-onlyfriends-icon',
  matchme: 'phone-matchme-icon',
  notes: 'phone-notes-icon',
  ai: 'phone-chatgpd-icon',
};

function PhoneBannerItem({ banner, onOpen, onDismiss }: {
  banner: PhoneBanner;
  onOpen: (banner: PhoneBanner) => void;
  onDismiss: (key: string, messageId: number) => void;
}) {
  // Hovering or focusing the banner holds it open; the countdown restarts afterwards.
  const [held, setHeld] = useState(false);
  const { key, messageId } = banner;
  const dismiss = useCallback(() => onDismiss(key, messageId), [key, messageId, onDismiss]);
  useEffect(() => {
    if (held) {
      return;
    }
    const timer = window.setTimeout(dismiss, phoneBannerDurationMs);
    return () => window.clearTimeout(timer);
  }, [dismiss, held]);

  const appLabel = phoneBannerAppLabels[banner.app];
  const open = () => {
    dismiss();
    onOpen(banner);
  };
  return (
    <div
      className={`phone-banner${held ? ' held' : ''}`}
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <button
        className="phone-banner-body"
        type="button"
        onClick={open}
        title={`Open in ${appLabel}`}
      >
        <span className={appIconClassNames[banner.app]} aria-hidden="true">{appIcons[banner.app]}</span>
        <span className="phone-banner-copy">
          <span className="phone-banner-heading">
            <strong>{banner.title}</strong>
            <span>{appLabel}</span>
          </span>
          <span className="phone-banner-text">{banner.text}</span>
        </span>
      </button>
      <button
        type="button"
        className="phone-banner-close"
        onClick={dismiss}
        aria-label="Close, keep unread"
        title="Close, keep unread"
      >
        <svg {...iconStroke} strokeWidth="2.2" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <span className="phone-banner-countdown" aria-hidden="true" />
    </div>
  );
}

/**
 * Drop-down banners for phone events that arrive while the Phone view is open.
 * Mounted per session, so events from before it opened stay quiet. Switching to
 * another phone owner also announces that owner's unread events of the latest
 * round, so they can be opened without a detour through the app.
 */
export function PhoneNotificationBanners({
  banners,
  ownerId,
  latestMessageId,
  latestRoundBaselineMessageId,
  onOpen,
}: PhoneNotificationBannersProps) {
  const [baselineMessageId, setBaselineMessageId] = useState(latestMessageId);
  const [handled, setHandled] = useState<ReadonlyMap<string, number>>(new Map());
  const [announcedOwnerId, setAnnouncedOwnerId] = useState(ownerId);
  // Keys are scoped by owner so a banner closed on one phone stays closed there
  // and never hides an event on another phone.
  const ownerBanners = useMemo(
    () => banners.map((banner) => ({ ...banner, key: `${ownerId}:${banner.key}` })),
    [banners, ownerId],
  );
  // Undo and regeneration remove messages and reuse their ids; replacement
  // events must be announced again.
  if (ownerId !== announcedOwnerId) {
    setAnnouncedOwnerId(ownerId);
    setBaselineMessageId(Math.min(baselineMessageId, latestRoundBaselineMessageId, latestMessageId));
  } else if (latestMessageId < baselineMessageId) {
    setBaselineMessageId(latestMessageId);
  }
  if ([...handled.values()].some((messageId) => messageId > latestMessageId)) {
    setHandled(new Map([...handled].filter(([, messageId]) => messageId <= latestMessageId)));
  }
  const dismiss = useCallback((key: string, messageId: number) => {
    setHandled((current) => new Map(current).set(key, messageId));
  }, []);

  const pending = pendingPhoneBanners(ownerBanners, baselineMessageId, new Set(handled.keys()));
  const [revealedKeys, setRevealedKeys] = useState<string[]>([]);
  const visible = pending.filter((banner) => revealedKeys.includes(banner.key));
  const nextKey = visible.length < maxVisiblePhoneBanners
    ? pending.find((banner) => !revealedKeys.includes(banner.key))?.key
    : undefined;
  const pendingKeys = pending.map((banner) => banner.key).join('\n');
  const someVisible = visible.length > 0;
  useEffect(() => {
    if (nextKey === undefined) {
      return;
    }
    const timer = window.setTimeout(() => {
      const stillPending = new Set(pendingKeys.split('\n'));
      setRevealedKeys((current) => [...current.filter((key) => stillPending.has(key)), nextKey]);
    }, someVisible ? phoneBannerStaggerMs : 0);
    return () => window.clearTimeout(timer);
  }, [nextKey, pendingKeys, someVisible]);
  if (visible.length === 0) {
    return null;
  }
  return (
    <div className="phone-banner-anchor">
      <div className="phone-banner-stack" aria-label="Phone notifications">
        {visible.map((banner) => (
          <PhoneBannerItem
            key={banner.key}
            banner={banner}
            onOpen={onOpen}
            onDismiss={dismiss}
          />
        ))}
      </div>
    </div>
  );
}
