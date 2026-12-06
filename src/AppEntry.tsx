import { Profiler, useEffect, useRef, useState } from 'react';
import App from './App';
import {
  loadAccountFeaturePreference,
  saveLastAccountUsername,
  saveAccountFeaturePreference,
} from './accounts/accountFeaturePreference';
import { LoginScreen } from './accounts/LoginScreen';
import { setAccountSession } from './accounts/accountSession';
import { AccountControlsContext } from './accounts/accountControls';
import { hideStartupSplash, onWorkspaceReady } from './app/startupSplash';
import { profileUiRender } from './diagnostics/uiPerformance';
import { PanelNavigation } from './navigation/PanelNavigation';

const handoffLeaveMs = 180;
const handoffFallbackMs = 4000;

export function AppEntry() {
  type Mode = 'loading' | 'setup' | 'create' | 'login' | 'ready';
  const [mode, setMode] = useState<Mode>('loading');
  const [accounts, setAccounts] = useState<{ username: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filenamePrivacy, setFilenamePrivacy] = useState(true);
  const startup = useRef<Promise<{ mode: Mode; accounts: { username: string }[] }> | null>(null);
  // After sign-in the sign-in screen covers the workspace while it assembles, instead of the splash.
  const [handoff, setHandoff] = useState<{ mode: Exclude<Mode, 'ready'>; phase: 'covering' | 'leaving' }>();
  const handoffCleanup = useRef<() => void>(undefined);

  useEffect(() => () => handoffCleanup.current?.(), []);

  useEffect(() => {
    if (mode === 'ready') return;
    return window.rpgraph?.onWindowCleanupBeforeClose?.(() =>
      window.rpgraph.finishWindowCloseCleanup());
  }, [mode]);

  useEffect(() => {
    let alive = true;
    startup.current ??= (async () => {
      // Web clients bypass the desktop account picker. Only an explicit web
      // flag counts: a desktop build with a missing/failed preload must still
      // fall through to the normal sign-in flow.
      const isWebClient = typeof window !== 'undefined' &&
        Boolean(window.__RPGRAPH_WEB_MODE__ || window.rpgraph?.isWebMode);
      const api = window.rpgraph?.accounts;
      if (isWebClient || loadAccountFeaturePreference() === 'disabled') {
        const items = await api?.list() ?? [];
        await api?.useLocal();
        return { mode: 'ready' as const, accounts: items };
      }
      const items = await api?.list() ?? [];
      return { mode: items.length ? 'login' as const : 'setup' as const, accounts: items };
    })();
    void startup.current.then(result => {
      if (!alive) return;
      setAccounts(result.accounts);
      setMode(result.mode);
      // A ready workspace keeps the splash until its start dialog is open.
      if (result.mode !== 'ready') hideStartupSplash();
    }).catch(error => {
      if (alive) { setError(String(error)); setMode('setup'); hideStartupSplash(); }
    });
    return () => { alive = false; };
  }, []);

  function openWorkspaceBehindSignIn() {
    handoffCleanup.current?.();
    let leaveTimer: ReturnType<typeof setTimeout> | undefined;
    const reveal = () => {
      clearTimeout(fallbackTimer);
      stopListening();
      setHandoff(current => current && { ...current, phase: 'leaving' });
      leaveTimer = setTimeout(() => setHandoff(undefined), handoffLeaveMs);
    };
    const stopListening = onWorkspaceReady(reveal);
    // Reveals the workspace even if it never reports completion.
    const fallbackTimer = setTimeout(reveal, handoffFallbackMs);
    handoffCleanup.current = () => { stopListening(); clearTimeout(fallbackTimer); clearTimeout(leaveTimer); };
    setHandoff({ mode: mode === 'ready' ? 'login' : mode, phase: 'covering' });
    setMode('ready');
  }

  async function enter(username: string, password: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const api = window.rpgraph?.accounts;
      if (!api) throw new Error('Local accounts require the desktop app.');
      const account = mode === 'create'
        ? await api.create(username, password)
        : await api.unlock(username, password);
      setAccountSession(password);
      setFilenamePrivacy(await api.getFilenamePrivacy?.() ?? true);
      setAccounts(items => items.some(item => item.username === account.username)
        ? items : [...items, account]);
      saveAccountFeaturePreference('enabled');
      saveLastAccountUsername(account.username);
      openWorkspaceBehindSignIn();
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  async function enterLocalWorkspace() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!saveAccountFeaturePreference('disabled')) throw new Error('Unable to remember your choice. Check local storage permissions.');
      await window.rpgraph?.accounts?.useLocal();
      setAccountSession('');
      openWorkspaceBehindSignIn();
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  async function openAccountEntry() {
    if (!window.confirm('Save your work before leaving this workspace. Continue to account selection?')) return;
    setMode('loading');
    setError('');
    let workspaceClosed = false;
    const previousPreference = loadAccountFeaturePreference();
    try {
      if (!saveAccountFeaturePreference('enabled')) throw new Error('Unable to remember the account preference.');
      await window.rpgraph?.accounts?.prepare();
      workspaceClosed = true;
      setAccountSession('');
      const items = await window.rpgraph?.accounts?.list() ?? [];
      setAccounts(items);
      setMode(items.length ? 'login' : 'create');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (workspaceClosed) {
        setError(message);
        setMode(accounts.length ? 'login' : 'setup');
      } else {
        // The workspace stays open, so the next start must reopen it as before.
        if (previousPreference) saveAccountFeaturePreference(previousPreference);
        window.alert(message);
        setMode('ready');
      }
    }
  }

  async function deleteAccount(password: string) {
    const api = window.rpgraph?.accounts;
    if (!api) throw new Error('Deleting accounts requires the desktop app.');
    await api.delete(password);
    setAccountSession('');
    saveAccountFeaturePreference('enabled');
    setAccounts([]);
    setMode('loading');
    setError('');
    try {
      const items = await api.list();
      setAccounts(items);
      setMode(items.length ? 'login' : 'create');
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      setMode('setup');
    }
  }

  const loginMode = mode === 'ready' ? handoff?.mode : mode;
  // Both children keep their positions so the sign-in screen is not remounted when the workspace mounts.
  return (<>
    {mode === 'ready' && <AccountControlsContext.Provider value={{
      hasAccounts: accounts.length > 0,
      openAccountEntry: () => void openAccountEntry(),
      deleteAccount,
      filenamePrivacy,
      setFilenamePrivacy: async (enabled) => {
        const api = window.rpgraph?.accounts;
        if (!api) throw new Error('Filename privacy requires a local account.');
        setFilenamePrivacy(await api.setFilenamePrivacy(enabled));
      },
      openFolder: async () => {
        const api = window.rpgraph?.accounts;
        if (!api) throw new Error('Account folders require the desktop app.');
        return api.openFolder();
      },
    }}><PanelNavigation>
      <Profiler id="App" onRender={profileUiRender}>
        <App />
      </Profiler>
    </PanelNavigation></AccountControlsContext.Provider>}
    {loginMode && <LoginScreen
      key={loginMode} mode={loginMode} accounts={accounts} busy={busy || !!handoff} error={error}
      handoff={mode === 'ready' ? handoff?.phase : undefined}
      onSubmit={(username, password) => void enter(username, password)}
      onCreateAccount={() => { setError(''); setMode('create'); }}
      onBack={() => { setError(''); setMode(accounts.length ? 'login' : 'setup'); }}
      onContinueWithoutAccount={() => void enterLocalWorkspace()}
    />}
  </>);
}
