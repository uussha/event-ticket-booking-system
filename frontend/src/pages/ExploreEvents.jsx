import EventCard from '../components/EventCard.jsx'
import { useClock } from '../eventDetails.js'
import { useApiList } from '../useApiList.js'

export default function ExploreEvents() {
  const { items, error, loading, reload } = useApiList('/events')
  const now = useClock()

  return (
    <section aria-labelledby="explore-title" className="space-y-6">
      <h1 id="explore-title" className="page-title">Explore Events</h1>
      {loading && <p role="status" className="list-notice">Loading events…</p>}
      {error && (
        <div role="alert" className="list-notice flex flex-wrap items-center justify-between gap-4">
          <p className="text-rose-800">{error}</p>
          <button type="button" className="sign-out" onClick={reload}>Try again</button>
        </div>
      )}
      {!loading && !error && (items.length ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((event) => <EventCard key={event.id} event={event} now={now} />)}
        </div>
      ) : <p className="list-notice">No upcoming events</p>)}
    </section>
  )
}
