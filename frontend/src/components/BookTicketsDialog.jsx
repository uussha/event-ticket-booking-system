import { useId, useRef, useState } from 'react'
import { useAuth } from '../auth.jsx'
import { eventHasStarted } from '../eventDetails.js'
import { formatCents, priceCents } from '../money.js'
import Dialog from './Dialog.jsx'

export default function BookTicketsDialog({ event, now, onDismiss, onBooked, onConflict }) {
  const { request } = useAuth()
  const quantityId = useId()
  const submitting = useRef(false)
  const [quantity, setQuantity] = useState('1')
  const [invalid, setInvalid] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tickets = /^\d+$/.test(quantity) ? Number(quantity) : 0
  const validQuantity = Number.isSafeInteger(tickets) && tickets > 0 && tickets <= event.seats_available
  const cents = priceCents(event.ticket_price)
  const estimate = validQuantity && cents !== null ? formatCents(cents * BigInt(tickets)) : null
  const started = eventHasStarted(event, now)

  async function submit(submission) {
    submission.preventDefault()
    if (submitting.current || eventHasStarted(event, Date.now())) return
    setInvalid(!validQuantity)
    setError('')
    if (!validQuantity) return

    submitting.current = true
    setBusy(true)
    try {
      await request(`/events/${event.id}/book`, { method: 'POST', body: { tickets } })
      onBooked(event.name, tickets)
    } catch (failure) {
      if (failure.status === 409) onConflict(failure.message)
      else setError(failure.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog title="Book tickets" description={event.name} busy={busy} onDismiss={onDismiss}>
      <form noValidate onSubmit={submit} aria-busy={busy} className="mt-5 space-y-4">
        {(started || error) && (
          <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">
            {started ? 'This event has already started.' : error}
          </p>
        )}
        <div>
          <label htmlFor={quantityId} className="form-label">Ticket quantity</label>
          <input
            id={quantityId} type="number" inputMode="numeric" min="1" max={event.seats_available} step="1"
            data-initial-focus className="form-input" value={quantity} disabled={busy}
            aria-invalid={invalid} aria-describedby={`${quantityId}-help`}
            onChange={(change) => { setQuantity(change.target.value); setInvalid(false) }}
          />
          <p id={`${quantityId}-help`} className={invalid ? 'field-error' : 'mt-2 text-sm text-slate-600'}>
            {invalid ? `Enter a whole number from 1 to ${event.seats_available}.` : `Up to ${event.seats_available} available`}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-indigo-50 px-4 py-3 text-sm">
          <span>Estimated total</span>
          <output aria-live="polite" className="font-semibold text-indigo-950">{estimate ?? '—'}</output>
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="sign-out" disabled={busy} onClick={onDismiss}>Close</button>
          <button type="submit" className="primary-button sm:w-auto" disabled={busy || started}>
            {busy ? 'Booking…' : 'Confirm booking'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
