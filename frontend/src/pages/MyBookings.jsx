import { useId, useState } from 'react'
import { Link } from 'react-router'
import CancelBookingDialog from '../components/CancelBookingDialog.jsx'
import { eventHasStarted, formatDate, useClock } from '../eventDetails.js'
import { useApiList } from '../useApiList.js'

function BookingCard({ booking, now, onCancel }) {
  const titleId = useId()
  const { event, tickets, total_price, booked_at, status, id } = booking
  const confirmed = status === 'confirmed'

  return (
    <article aria-labelledby={titleId} className="event-card gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-indigo-700">Booking #{id}</p>
          <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight text-slate-950">{event.name}</h2>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${confirmed ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
          {confirmed ? 'Confirmed' : 'Cancelled'}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-600">
        <span>{event.event_code}</span><span>{event.category}</span><span>{event.venue}</span>
      </div>
      <dl className="grid gap-4 border-t border-indigo-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-slate-600">Event starts</dt>
          <dd className="mt-1 font-medium"><time dateTime={event.starts_at}>{formatDate(event.starts_at)}</time></dd>
        </div>
        <div>
          <dt className="text-slate-600">Booked on</dt>
          <dd className="mt-1 font-medium"><time dateTime={booked_at}>{formatDate(booked_at)}</time></dd>
        </div>
        <div>
          <dt className="text-slate-600">Quantity</dt>
          <dd className="mt-1 font-medium">{tickets} {tickets === 1 ? 'ticket' : 'tickets'}</dd>
        </div>
        <div>
          <dt className="text-slate-600">Original total</dt>
          <dd className="mt-1 font-semibold text-indigo-950">{total_price}</dd>
        </div>
      </dl>
      {confirmed && !eventHasStarted(event, now) && (
        <button type="button" onClick={() => onCancel(booking)} className="self-start rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-800 hover:bg-rose-50">
          Cancel Booking
        </button>
      )}
    </article>
  )
}

export default function MyBookings() {
  const { items, error, loading, reload } = useApiList('/bookings/me')
  const now = useClock()
  const [selected, setSelected] = useState(null)
  const [feedback, setFeedback] = useState(null)

  function showCancellation(booking) {
    setFeedback(null)
    setSelected(booking)
  }

  function finishCancellation(message, failed = false) {
    setSelected(null)
    setFeedback({ message, failed })
    reload()
  }

  return (
    <section aria-labelledby="bookings-title" className="space-y-6">
      <h1 id="bookings-title" className="page-title">My Bookings</h1>
      {feedback && (
        <p role={feedback.failed ? 'alert' : 'status'} className={`list-notice ${feedback.failed ? 'text-rose-800' : 'text-indigo-900'}`}>
          {feedback.message}
        </p>
      )}
      {loading && <p role="status" className="list-notice">Loading bookings…</p>}
      {error && (
        <div role="alert" className="list-notice flex flex-wrap items-center justify-between gap-4">
          <p className="text-rose-800">{error}</p>
          <button type="button" className="sign-out" onClick={reload}>Try again</button>
        </div>
      )}
      {!loading && !error && (items.length ? (
        <div className="grid gap-4">
          {items.map((booking) => <BookingCard key={booking.id} booking={booking} now={now} onCancel={showCancellation} />)}
        </div>
      ) : (
        <div className="list-notice flex flex-wrap items-center justify-between gap-4">
          <p>You have no bookings yet</p>
          <Link to="/events" className="sign-out">Explore Events</Link>
        </div>
      ))}
      {selected && (
        <CancelBookingDialog
          booking={selected} now={now} onDismiss={() => setSelected(null)}
          onCancelled={(name) => finishCancellation(`Booking for ${name} cancelled.`)}
          onConflict={(message) => finishCancellation(message, true)}
        />
      )}
    </section>
  )
}
