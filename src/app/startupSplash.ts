// Controls the splash inlined in index.html. It covers the window while the
// workspace assembles itself, so settings-driven layout changes and the start
// dialog do not appear one after another.

const minimumVisibleMs = 2000;
const leaveDurationMs = 180;
// Reveals the app even if startup never reports completion.
const fallbackHideMs = 4000;

let hideTimer: ReturnType<typeof setTimeout> | undefined;
let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

function splashElement() {
  return typeof document === 'undefined' ? null : document.getElementById('startup-splash');
}

function clearTimers() {
  clearTimeout(hideTimer);
  clearTimeout(fallbackTimer);
  hideTimer = undefined;
  fallbackTimer = undefined;
}

function armFallback() {
  fallbackTimer = setTimeout(hideStartupSplash, fallbackHideMs);
}

export function hideStartupSplash() {
  const element = splashElement();
  if (!element || element.hidden) return;
  clearTimers();
  // The inlined splash is visible from the first paint of the document.
  const remaining = Math.max(0, minimumVisibleMs - performance.now());
  hideTimer = setTimeout(() => {
    element.classList.add('is-leaving');
    hideTimer = setTimeout(() => {
      element.hidden = true;
      hideTimer = undefined;
    }, leaveDurationMs);
  }, remaining);
}

const workspaceReadyListeners = new Set<() => void>();

/** Runs once when the workspace reports that its start dialog is open. */
export function onWorkspaceReady(listener: () => void) {
  const once = () => { workspaceReadyListeners.delete(once); listener(); };
  workspaceReadyListeners.add(once);
  return () => { workspaceReadyListeners.delete(once); };
}

/** Called by the workspace once it is assembled; reveals it behind the splash or sign-in screen. */
export function workspaceReady() {
  hideStartupSplash();
  for (const listener of [...workspaceReadyListeners]) listener();
}

if (splashElement()) armFallback();
