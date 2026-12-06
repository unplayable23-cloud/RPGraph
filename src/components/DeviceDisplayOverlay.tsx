import type { DisplayCondition } from '../devices/deviceInventory';

type DeviceDisplayOverlayProps = {
  display: DisplayCondition;
  /** Accessible label for the damaged state, e.g. "Phone display: cracked". */
  label: string;
};

/**
 * Physical display-condition effect (cracked glass, dead pixels, ...).
 * Additive only: renders nothing for a normal display, never intercepts
 * pointer input, and never changes the wrapped app's layout or behavior.
 */
export function DeviceDisplayOverlay({ display, label }: DeviceDisplayOverlayProps) {
  if (display === 'normal') {
    return null;
  }
  return (
    <div
      className={`display-condition-overlay is-${display}`}
      role="img"
      aria-label={label}
    >
      {(display === 'cracked' || display === 'shattered') && (
        <svg className="display-condition-cracks" viewBox="0 0 100 160" preserveAspectRatio="none" aria-hidden="true">
          <polyline points="22,-2 30,28 24,55 38,84 33,115 44,162" />
          <polyline points="30,28 48,36 62,30" />
          <polyline points="24,55 10,70 4,92" />
          <polyline points="38,84 56,96 70,118 66,150" />
          {display === 'shattered' && (
            <>
              <polyline points="78,-2 70,30 82,60 74,95 86,130 80,162" />
              <polyline points="70,30 52,44" />
              <polyline points="82,60 98,72" />
              <polyline points="4,120 26,128 40,146" />
              <polyline points="56,96 40,108" />
            </>
          )}
        </svg>
      )}
      {display === 'dead-pixels' && (
        <span className="display-condition-dead-pixels" aria-hidden="true">
          <i style={{ left: '18%', top: '24%' }} />
          <i style={{ left: '63%', top: '41%' }} />
          <i style={{ left: '41%', top: '66%' }} />
          <i style={{ left: '76%', top: '78%' }} />
          <i style={{ left: '30%', top: '86%' }} />
        </span>
      )}
    </div>
  );
}

type DeviceScreenWrapProps = {
  display: DisplayCondition;
  overlayLabel: string;
  children: React.ReactNode;
};

/**
 * Relative-positioned wrapper that anchors the display-condition overlay.
 * When the display is normal (the standard undamaged state), it returns
 * the children directly without wrapping, adding zero extra DOM.
 */
export function DeviceScreenWrap({ display, overlayLabel, children }: DeviceScreenWrapProps) {
  if (display === 'normal') {
    return <>{children}</>;
  }
  return (
    <div className="device-screen-wrap">
      {children}
      <DeviceDisplayOverlay display={display} label={overlayLabel} />
    </div>
  );
}
