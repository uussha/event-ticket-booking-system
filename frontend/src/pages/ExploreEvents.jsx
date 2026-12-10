import { useState } from 'react'
import BookTicketsDialog from '../components/BookTicketsDialog.jsx'
import EventCard from '../components/EventCard.jsx'
import EventFilters from '../components/EventFilters.jsx'
import { useClock } from '../eventDetails.js'
import { useApiList } from '../useApiList.js'

export default function ExploreEvents() {
  const [filters, setFilters] = useState('')
  const [selected, setSelected] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const { items, error, loading, reload } = useApiList(filters ? `/events/search?${filters}` : '/events')
  const now = useClock()

  function search(query) {
    if (query === filters) reload()
    else setFilters(query)
  }

  function showBooking(event) {
    setFeedback(null)
    setSelected(event)
  }

  function finishBooking(message, failed = false) {
    setSelected(null)
    setFeedback({ message, failed })
    reload()
  }

  return (
    <section aria-labelledby="explore-title" className="space-y-6">
      <h1 id="explore-title" className="page-title">Explore Events</h1>
      <EventFilters onSearch={search} />
      {feedback && (
        <p role={feedback.failed ? 'alert' : 'status'} className={`list-notice ${feedback.failed ? 'text-rose-800' : 'text-indigo-900'}`}>
          {feedback.message}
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
          {items.map((event) => <EventCard key={event.id} event={event} now={now} onBook={showBooking} />)}
        </div>
      ) : <p className="list-notice">{filters ? 'No events match your filters' : 'No upcoming events'}</p>)}
      {selected && (
        <BookTicketsDialog
          event={selected} now={now} onDismiss={() => setSelected(null)}
          onBooked={(name, tickets) => finishBooking(`Booked ${tickets} ${tickets === 1 ? 'ticket' : 'tickets'} for ${name}.`)}
          onConflict={(message) => finishBooking(message, true)}
        />
      )}
    </section>
  )
}
