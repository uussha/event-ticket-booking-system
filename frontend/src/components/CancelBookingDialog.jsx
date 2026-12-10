import { useRef, useState } from 'react'
import { useAuth } from '../auth.jsx'
import { eventHasStarted } from '../eventDetails.js'
import Dialog from './Dialog.jsx'

export default function CancelBookingDialog({ booking, now, onDismiss, onCancelled, onConflict }) {
  const { request } = useAuth()
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = eventHasStarted(booking.event, now)

  async function cancel(submission) {
    submission.preventDefault()
    if (submitting.current || eventHasStarted(booking.event, Date.now())) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await request(`/bookings/${booking.id}/cancel`, { method: 'POST' })
      onCancelled(booking.event.name)
    } catch (failure) {
      if (failure.status === 409) onConflict(failure.message)
      else setError(failure.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog
      title="Cancel booking?"
      description={`Cancelling your booking for ${booking.event.name} will release your ${booking.tickets === 1 ? 'seat' : 'seats'}.`}
      busy={busy} onDismiss={onDismiss}
    >
      <form onSubmit={cancel} aria-busy={busy} className="mt-5 space-y-4">
        {(started || error) && (
          <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">
            {started ? 'This event has already started.' : error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" data-initial-focus className="sign-out" disabled={busy} onClick={onDismiss}>
            Keep booking
          </button>
          <button type="submit" className="danger-button" disabled={busy || started}>
            {busy ? 'Cancelling…' : 'Confirm cancellation'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
