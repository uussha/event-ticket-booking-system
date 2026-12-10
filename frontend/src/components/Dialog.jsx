import { useEffect, useId, useRef } from 'react'

export default function Dialog({ title, description, busy, onDismiss, children }) {
  const titleId = useId()
  const descriptionId = useId()
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog.showModal()
    dialog.querySelector('[data-initial-focus]')?.focus()
    return () => {
      dialog.close()
      const target = opener instanceof HTMLElement && opener.isConnected
        ? opener
        : document.getElementById('main-content')
      target?.focus()
    }
  }, [])

  function cancel(event) {
    event.preventDefault()
    if (!busy) onDismiss()
  }

  return (
    <dialog
      ref={ref} aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={cancel}
      className="event-dialog"
    >
      <h2 id={titleId} className="text-xl font-semibold text-slate-950">{title}</h2>
      <p id={descriptionId} className="mt-2 text-sm leading-relaxed text-slate-600">{description}</p>
      {children}
    </dialog>
  )
}
