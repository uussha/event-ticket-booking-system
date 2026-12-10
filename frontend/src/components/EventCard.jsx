import { useId } from 'react'
import { eventHasStarted, formatDate } from '../eventDetails.js'

const artwork = {
  concert: 'music',
  sports: 'sports',
  theatre: 'stage',
  theater: 'stage',
  conference: 'talks',
}

export default function EventCard({ event, now, onBook, children }) {
  const titleId = useId()
  const { category, event_code, name, seats_available, starts_at, ticket_price, venue } = event
  const started = eventHasStarted(event, now)
  const soldOut = seats_available === 0
  const status = started ? 'Already started' : soldOut ? 'Sold out' : 'Available'
  const badge = started ? 'bg-slate-100 text-slate-700' : soldOut ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'

  return (
    <article aria-labelledby={titleId} className="event-card">
      <div className={`event-art event-art-${artwork[category.toLowerCase().trim()] ?? 'default'}`}>
        <span className="relative rounded-full border border-white/35 bg-indigo-950/65 px-3 py-1 text-xs font-semibold text-white">{category}</span>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div>
          <p className="text-xs font-medium text-indigo-700">{event_code}</p>
          <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight text-slate-950">{name}</h2>
          <p className="mt-2 text-sm text-slate-600">{venue}</p>
          <time className="mt-1 block text-sm text-slate-600" dateTime={starts_at}>{formatDate(starts_at)}</time>
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-indigo-100 pt-4">
          <p className="text-sm text-slate-600"><strong className="text-base text-slate-950">{ticket_price}</strong> per ticket</p>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge}`}>{status}</span>
        </div>
        <p className="text-sm text-slate-600">{seats_available} {seats_available === 1 ? 'seat' : 'seats'} available</p>
        {onBook && (
          <button type="button" className="primary-button" disabled={started || soldOut} onClick={() => onBook(event)}>
            Book Tickets
          </button>
        )}
        {children}
      </div>
    </article>
  )
}
