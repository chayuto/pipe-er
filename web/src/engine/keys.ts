export function isEditable(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null
}

/** Keys that must never trigger browser defaults (page scroll, Firefox Quick Find) outside editable fields. */
const SWALLOW = new Set([' ', '/', "'", 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

/**
 * Shared capture-phase keyboard guard. Returns the normalized key, or null when
 * the event should be ignored (editable focus, modifiers). Always swallows the
 * browser-default keys, even when the app does nothing with them.
 */
export function guardKey(e: KeyboardEvent): string | null {
  if (isEditable(e.target) || e.ctrlKey || e.metaKey || e.altKey) return null
  if (SWALLOW.has(e.key)) e.preventDefault()
  return e.key.length === 1 ? e.key.toLowerCase() : e.key
}
