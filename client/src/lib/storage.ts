/**
 * localStorage that never throws.
 *
 * Some browsers refuse access to saved settings: in-app browsers (Instagram,
 * Telegram) and phones with "block all cookies" turned on. Reading
 * `localStorage` there throws "Access is denied for this document", and the
 * whole app showed the error screen. These helpers fall back to memory, so
 * the app works; settings are just forgotten when the page closes.
 */
const memory = new Map<string, string>();

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getSaved(key: string): string | null {
  try {
    const s = store();
    if (s) return s.getItem(key);
  } catch {
    // blocked: use memory
  }
  return memory.has(key) ? memory.get(key)! : null;
}

export function setSaved(key: string, value: string): void {
  memory.set(key, value);
  try {
    store()?.setItem(key, value);
  } catch {
    // blocked or full: memory keeps it for this visit
  }
}
