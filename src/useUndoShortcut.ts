import { useEffect, useEffectEvent } from 'react'

// Both chart modes and the day view use their own existing undo action. Never
// intercept native text history, a dialog's draft, or an in-progress drag.
export function useUndoShortcut(enabled: boolean, undo: () => void) {
  const apply = useEffectEvent(undo)
  useEffect(() => {
    if (!enabled) return
    // Starting HTML drag-and-drop cancels pointer events; its drag stays live.
    let dragging = false
    let pressed = false
    const drag = (e: DragEvent) => (dragging = e.type === 'dragstart')
    const pointer = (e: PointerEvent) => (pressed = e.type === 'pointerdown')
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        pressed ||
        dragging ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== 'z' ||
        document.querySelector('dialog[open], .timer-docked')
      )
        return
      const target = e.target instanceof Element ? e.target : document.activeElement
      if (target?.closest('textarea, input:not([type=checkbox]), [contenteditable], .cm-editor')) return
      e.preventDefault()
      apply()
    }
    const controller = new AbortController()
    const capture = { capture: true, signal: controller.signal }
    document.addEventListener('pointerdown', pointer, capture)
    document.addEventListener('pointerup', pointer, capture)
    document.addEventListener('pointercancel', pointer, capture)
    document.addEventListener('dragstart', drag, capture)
    document.addEventListener('dragend', drag, capture)
    document.addEventListener('drop', drag, capture)
    window.addEventListener('blur', () => (dragging = pressed = false), { signal: controller.signal })
    document.addEventListener('keydown', shortcut, { signal: controller.signal })
    return () => controller.abort()
  }, [enabled])
}
