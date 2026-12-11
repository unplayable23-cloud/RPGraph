import { useMemo, useState } from 'react';
import { generateQrMatrix } from '../utils/qrCodeSvg';
import { copyTextToClipboard } from '../utils/clipboard';

export type WebServerStatusData = {
  running: boolean;
  port: number;
  host: string;
  autoStart: boolean;
  ips: string[];
  lanIps?: string[];
  tailscaleIps?: string[];
  url: string;
  tailscaleUrl?: string | null;
  localUrl: string;
  authToken?: string;
  pairingUrl?: string;
};

function isTailscaleAddress(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function WebServerDialog({
  status,
  onStart,
  onStop,
  onClose,
}: {
  status: WebServerStatusData;
  onStart: (port: number, options?: { rotateToken?: boolean }) => Promise<void>;
  onStop: () => Promise<void>;
  onClose: () => void;
}) {
  const [portDraft, setPortDraft] = useState(String(status.port || 3040));
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [selectedQrIp, setSelectedQrIp] = useState<string>(
    () => status.tailscaleIps?.[0] || status.ips[0] || '127.0.0.1',
  );
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeQrIp = status.ips.includes(selectedQrIp)
    ? selectedQrIp
    : status.tailscaleIps?.[0] || status.ips[0] || '127.0.0.1';

  const buildPairedUrl = (ip: string) => {
    const base = `http://${ip}:${status.port}`;
    return status.authToken ? `${base}/?token=${status.authToken}` : base;
  };

  const primaryPairedUrl = buildPairedUrl(activeQrIp);
  const qrMatrix = useMemo(
    () => (status.running ? generateQrMatrix(primaryPairedUrl) : null),
    [status.running, primaryPairedUrl],
  );

  const handleToggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (status.running) {
        await onStop();
      } else {
        const port = Number(portDraft) || 3040;
        await onStart(port);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPort = async () => {
    setBusy(true);
    setError(null);
    try {
      const port = Number(portDraft) || 3040;
      await onStart(port);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPairing = async () => {
    setBusy(true);
    setError(null);
    try {
      const port = Number(portDraft) || status.port || 3040;
      await onStart(port, { rotateToken: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="text-dialog node-text-dialog webserver-dialog" role="dialog" aria-label="Web Server & Mobile Access">
        <div className="dialog-header">
          <div>
            <h2>Web Server &amp; Mobile Access</h2>
            <p>Open and play RPGraph Studio on your phone over Wi-Fi or Tailscale</p>
          </div>
          <button type="button" className="close-button" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="text-form webserver-dialog-body" style={{ padding: '16px 20px', gap: '16px', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
          {error && (
            <div className="run-note" style={{ color: '#f87171', background: 'rgba(239,68,68,0.1)', padding: '8px 12px', borderRadius: '6px' }}>
              {error}
            </div>
          )}

          {/* Main Status & Toggle Card */}
          <div className="webserver-status-card">
            <div className="webserver-status-info">
              <span className={`webserver-badge ${status.running ? 'online' : 'offline'}`}>
                {status.running ? '● ONLINE' : '○ OFFLINE'}
              </span>
              <span className="webserver-status-meta">
                {status.running
                  ? `Listening on 0.0.0.0:${status.port} · Authenticated bridge active`
                  : 'Web server is currently stopped'}
              </span>
            </div>
            <button
              type="button"
              className={`webserver-toggle-button ${status.running ? 'turn-off' : 'turn-on'}`}
              onClick={() => void handleToggle()}
              disabled={busy}
            >
              {busy ? 'Working ...' : status.running ? 'Turn Offline' : 'Turn Online'}
            </button>
          </div>

          {/* Port Configuration */}
          <div className="webserver-config-section">
            <label className="node-field-label">
              PORT NUMBER (listen to 0.0.0.0)
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
                <input
                  type="number"
                  min="1024"
                  max="65535"
                  value={portDraft}
                  onChange={(e) => setPortDraft(e.target.value)}
                  style={{ width: '130px', fontSize: '14px', fontWeight: 600 }}
                  placeholder="3040"
                />
                {status.running && Number(portDraft) !== status.port && (
                  <button
                    type="button"
                    className="lorebook-button"
                    onClick={() => void handleApplyPort()}
                    disabled={busy}
                  >
                    Apply &amp; Restart on :{portDraft}
                  </button>
                )}
              </div>
            </label>
            <span className="run-note" style={{ marginTop: '4px' }}>
              Standard default is <strong>3040</strong>. Paired phones stay paired across restarts until you reset pairing.
            </span>
          </div>

          {/* Mobile Connection Info + Pairing QR */}
          {status.running && (
            <div className="webserver-connection-section">
              <span className="node-field-label">MOBILE PHONE ADDRESSES (Wi-Fi / LAN / Tailscale)</span>
              {status.ips.map((ip) => {
                const plainUrl = `http://${ip}:${status.port}`;
                const pairedUrl = buildPairedUrl(ip);
                const isTailscale = isTailscaleAddress(ip);
                const isWifi = ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.');
                const isCopied = copiedIp === ip;
                return (
                  <div className="webserver-url-box" key={ip} style={{ marginTop: '6px', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="webserver-url-text">{plainUrl}</span>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: isTailscale ? 'rgba(56, 189, 248, 0.16)' : 'rgba(148, 163, 184, 0.14)',
                            color: isTailscale ? '#38bdf8' : '#cbd5e1',
                            border: isTailscale ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid rgba(148, 163, 184, 0.25)',
                          }}
                        >
                          {isTailscale ? 'TAILSCALE' : isWifi ? 'WI-FI / LAN' : 'INTERFACE'}
                        </span>
                      </div>
                      <span className="run-note" style={{ fontSize: '11px', color: '#94a3b8' }}>
                        {isTailscale
                          ? 'Reachable anywhere on your personal tailnet'
                          : 'Reachable on the same local Wi-Fi network'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      {status.ips.length > 1 && (
                        <button
                          type="button"
                          className="lorebook-button"
                          onClick={() => setSelectedQrIp(ip)}
                          style={{
                            padding: '6px 10px',
                            fontSize: '11.5px',
                            opacity: activeQrIp === ip ? 1 : 0.7,
                            borderColor: activeQrIp === ip ? 'rgba(56, 189, 248, 0.5)' : undefined,
                          }}
                        >
                          {activeQrIp === ip ? '● QR Target' : 'Show QR'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="lorebook-button"
                        onClick={() => {
                          void copyTextToClipboard(pairedUrl);
                          setCopiedIp(ip);
                          setTimeout(() => setCopiedIp(null), 2000);
                        }}
                        style={{ padding: '6px 14px', fontWeight: 600 }}
                      >
                        {isCopied ? '✓ Copied Paired Link!' : 'Copy Paired Link'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Instant QR Pairing Card */}
              {qrMatrix && (
                <div
                  style={{
                    marginTop: '12px',
                    padding: '14px',
                    borderRadius: '12px',
                    background: 'rgba(15, 23, 42, 0.65)',
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '16px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      background: '#ffffff',
                      padding: '10px',
                      borderRadius: '10px',
                      display: 'inline-flex',
                      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.35)',
                    }}
                    aria-label={`QR code for ${primaryPairedUrl}`}
                  >
                    <svg
                      width={132}
                      height={132}
                      viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                      shapeRendering="crispEdges"
                    >
                      <rect width={qrMatrix.length} height={qrMatrix.length} fill="#ffffff" />
                      {qrMatrix.map((row, r) =>
                        row.map((dark, c) =>
                          dark ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0c1320" /> : null,
                        ),
                      )}
                    </svg>
                  </div>

                  <div style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <strong style={{ color: '#f1f5f9', fontSize: '13.5px' }}>
                      One-Scan Phone Pairing ({isTailscaleAddress(activeQrIp) ? 'Tailscale' : 'Wi-Fi'})
                    </strong>
                    <span className="run-note" style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.5 }}>
                      Scan with your phone camera to open <code>http://{activeQrIp}:{status.port}</code> with the session token pre-paired.
                    </span>
                    {status.authToken && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                        <code style={{ fontSize: '11px', color: '#cbd5e1', background: 'rgba(2, 6, 23, 0.6)', padding: '3px 7px', borderRadius: '5px' }}>
                          Token: {showToken ? status.authToken : `${status.authToken.slice(0, 8)}…${status.authToken.slice(-6)}`}
                        </code>
                        <button
                          type="button"
                          className="lorebook-button"
                          style={{ padding: '3px 8px', fontSize: '11px' }}
                          onClick={() => setShowToken((v) => !v)}
                        >
                          {showToken ? 'Hide' : 'Reveal'}
                        </button>
                        <button
                          type="button"
                          className="lorebook-button"
                          style={{ padding: '3px 8px', fontSize: '11px' }}
                          onClick={() => void handleResetPairing()}
                          disabled={busy}
                          title="Generate a new pairing token and disconnect previously paired browsers"
                        >
                          Reset Pairing
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div style={{ marginTop: '10px' }}>
                <span className="node-field-label">LOCAL PC ADDRESS</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <code style={{ color: '#cbd5e1', fontSize: '13px' }}>{status.localUrl}</code>
                  <a
                    href={status.authToken ? `${status.localUrl}/?token=${status.authToken}` : status.localUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: '#38bdf8', fontSize: '12px', textDecoration: 'none' }}
                  >
                    Open in Browser ↗
                  </a>
                </div>
              </div>

              <div className="webserver-instructions">
                <strong>How to open on your phone:</strong>
                <ol style={{ margin: '6px 0 0 16px', padding: 0, fontSize: '12.5px', color: '#94a3b8', lineHeight: 1.6 }}>
                  <li>Scan the QR code above or open the copied link in Safari or Chrome.</li>
                  <li>All features (Storybook, Chat, Lorebook, Memory, File Uploads, and AI generations) stay in sync.</li>
                  <li><em>Tip:</em> Tap &ldquo;Add to Home Screen&rdquo; in your phone browser for a standalone full-screen app!</li>
                </ol>
              </div>
            </div>
          )}
        </div>

        <div className="dialog-footer" style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 20px', borderTop: '1px solid rgba(148, 163, 184, 0.12)' }}>
          <button type="button" className="connection-button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
