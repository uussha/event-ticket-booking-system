import { useRef, useState } from 'react'
import { useAuth } from '../auth.jsx'
import { AddSeatsDialog, DeleteEventDialog, EventFormDialog } from '../components/AdminEventDialogs.jsx'
import EventCard from '../components/EventCard.jsx'
import { useClock } from '../eventDetails.js'
import { useApiList } from '../useApiList.js'

export default function AdminDashboard() {
  const { request } = useAuth()
  const { items, loading, error, reload } = useApiList('/events')
  const now = useClock()
  const pending = useRef(false)
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState(null)
  const [notice, setNotice] = useState(null)

  function open(type, event = null) {
    setAction({ type, event })
    setFormError(null)
    setNotice(null)
  }

  async function changeEvent(path, options, message) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setFormError(null)
    try {
      await request(path, options)
      setAction(null)
      setNotice({ message, failed: false })
      reload()
    } catch (failure) {
      if (action.type === 'edit' && failure.status === 409 && failure.message.startsWith('Seat availability changed.')) {
        setAction(null)
        setNotice({ message: failure.message, failed: true })
        reload()
      } else {
        setFormError(failure)
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function saveEvent(body) {
    if (action.type === 'create') {
      return changeEvent('/events', { method: 'POST', body }, 'Event created.')
    }
    const { id, seat_version } = action.event
    return changeEvent(`/events/${id}?expected_seat_version=${seat_version}`, { method: 'PUT', body }, 'Event updated.')
  }

  const dialogProps = { busy, error: formError, onDismiss: () => setAction(null) }

  return (
    <section aria-labelledby="admin-title" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="admin-title" className="page-title">Admin Dashboard</h1>
        <button type="button" className="primary-button sm:w-auto" onClick={() => open('create')}>Create Event</button>
      </div>
      {notice && (
        <p role={notice.failed ? 'alert' : 'status'} className={`list-notice ${notice.failed ? 'text-rose-800' : 'text-indigo-900'}`}>
          {notice.message}
        </p>
      )}
      {loading && <p role="status" className="list-notice">Loading events…</p>}
      {error && (
        <div role="alert" className="list-notice flex flex-wrap items-center justify-between gap-4">
          <p className="text-rose-800">{error}</p>
          <button type="button" className="sign-out" onClick={reload}>Try again</button>
        </div>
      )}
      {!loading && !error && (items.length ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((event) => (
            <EventCard key={event.id} event={event} now={now}>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="sign-out" onClick={() => open('edit', event)}>Edit Event</button>
                <button type="button" className="sign-out" onClick={() => open('seats', event)}>Add Seats</button>
                <button type="button" className="sign-out text-rose-800" onClick={() => open('delete', event)}>Delete Event</button>
              </div>
            </EventCard>
          ))}
        </div>
      ) : <p className="list-notice">No upcoming events</p>)}
      {(action?.type === 'create' || action?.type === 'edit') && (
        <EventFormDialog event={action.event} {...dialogProps} onSubmit={saveEvent} />
      )}
      {action?.type === 'delete' && (
        <DeleteEventDialog
          event={action.event} {...dialogProps}
          onSubmit={() => changeEvent(`/events/${action.event.id}`, { method: 'DELETE' }, 'Event deleted.')}
        />
      )}
      {action?.type === 'seats' && (
        <AddSeatsDialog
          event={action.event} {...dialogProps}
          onSubmit={(seats) => changeEvent(
            `/events/${action.event.id}/add-seats`, { method: 'POST', body: { seats } },
            `Added ${seats} ${seats === 1 ? 'seat' : 'seats'} to ${action.event.name}.`,
          )}
        />
      )}
    </section>
  )
}
