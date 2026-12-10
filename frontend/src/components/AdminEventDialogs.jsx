import { useId, useState } from 'react'
import { priceCents } from '../money.js'
import Dialog from './Dialog.jsx'

const textFields = [
  ['event_code', 'Event code'],
  ['name', 'Event name'],
  ['venue', 'Venue'],
  ['category', 'Category'],
]

function localDateTime(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

function wholeNumber(value) {
  const number = /^\d+$/.test(value) ? Number(value) : NaN
  return Number.isSafeInteger(number) ? number : null
}

function Field({ name, label, type = 'text', inputMode, value, error, busy, initial = false }) {
  const id = useId()
  return (
    <div className="min-w-0">
      <label className="form-label" htmlFor={id}>{label}</label>
      <input
        id={id} name={name} type={type} inputMode={inputMode} defaultValue={value}
        required disabled={busy} className="form-input" data-initial-focus={initial || undefined}
        aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  )
}

function FormError({ error }) {
  return error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error.message}</p> : null
}

function Actions({ busy, onDismiss, label, pendingLabel, destructive = false }) {
  return (
    <div className="flex flex-wrap justify-end gap-3">
      <button
        type="button" className="sign-out" disabled={busy} onClick={onDismiss}
        data-initial-focus={destructive || undefined}
      >
        {destructive ? 'Keep event' : 'Close'}
      </button>
      <button type="submit" className={destructive ? 'danger-button' : 'primary-button sm:w-auto'} disabled={busy}>
        {busy ? pendingLabel : label}
      </button>
    </div>
  )
}

export function EventFormDialog({ event, busy, error, onDismiss, onSubmit }) {
  const initialStart = event ? localDateTime(new Date(event.starts_at)) : ''
  const [errors, setErrors] = useState({})

  function submit(submission) {
    submission.preventDefault()
    if (busy) return
    const values = Object.fromEntries([...new FormData(submission.currentTarget)].map(([key, value]) => [key, value.trim()]))
    const problems = {}
    for (const [name, label] of textFields) {
      if (!values[name]) problems[name] = `${label} is required.`
    }

    const start = new Date(values.starts_at)
    if (Number.isNaN(start.getTime()) || localDateTime(start) !== values.starts_at) {
      problems.starts_at = 'Enter a valid local date and time.'
    }
    if (priceCents(values.ticket_price) === null) problems.ticket_price = 'Enter a nonnegative price with up to two decimal places.'
    const seats = wholeNumber(values.seats_available)
    if (seats === null) problems.seats_available = 'Enter a nonnegative whole number.'

    setErrors(problems)
    if (!Object.keys(problems).length) {
      onSubmit({
        ...values,
        starts_at: event && values.starts_at === initialStart ? event.starts_at : start.toISOString(),
        seats_available: seats,
      })
    }
  }

  function fieldError(name) {
    return errors[name] ?? error?.fields?.[name]
  }

  return (
    <Dialog title={event ? 'Edit event' : 'Create event'} description="Enter the start time in your local timezone." busy={busy} onDismiss={onDismiss}>
      <form noValidate onSubmit={submit} aria-busy={busy} className="mt-5 space-y-4">
        <FormError error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          {textFields.map(([name, label], index) => (
            <Field key={name} name={name} label={label} value={event?.[name]} error={fieldError(name)} busy={busy} initial={index === 0} />
          ))}
        </div>
        <Field name="starts_at" label="Date and time" type="datetime-local" value={initialStart} error={fieldError('starts_at')} busy={busy} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="ticket_price" label="Ticket price" inputMode="decimal" value={event?.ticket_price} error={fieldError('ticket_price')} busy={busy} />
          <Field name="seats_available" label="Available seats" inputMode="numeric" value={event?.seats_available} error={fieldError('seats_available')} busy={busy} />
        </div>
        <Actions busy={busy} onDismiss={onDismiss} label={event ? 'Save changes' : 'Create event'} pendingLabel="Saving…" />
      </form>
    </Dialog>
  )
}

export function AddSeatsDialog({ event, busy, error, onDismiss, onSubmit }) {
  const [invalid, setInvalid] = useState(false)

  function submit(submission) {
    submission.preventDefault()
    if (busy) return
    const seats = wholeNumber(new FormData(submission.currentTarget).get('seats').trim())
    setInvalid(seats === null || seats === 0)
    if (seats > 0) onSubmit(seats)
  }

  return (
    <Dialog title="Add seats" description={event.name} busy={busy} onDismiss={onDismiss}>
      <form noValidate onSubmit={submit} aria-busy={busy} className="mt-5 space-y-4">
        <FormError error={error} />
        <Field
          name="seats" label="Seats to add" inputMode="numeric" busy={busy} initial
          error={invalid ? 'Enter a positive whole number.' : error?.fields?.seats}
        />
        <Actions busy={busy} onDismiss={onDismiss} label="Add seats" pendingLabel="Adding seats…" />
      </form>
    </Dialog>
  )
}

export function DeleteEventDialog({ event, busy, error, onDismiss, onSubmit }) {
  function submit(submission) {
    submission.preventDefault()
    onSubmit()
  }

  return (
    <Dialog title="Delete event?" description={`${event.name} will be removed from the event list.`} busy={busy} onDismiss={onDismiss}>
      <form onSubmit={submit} aria-busy={busy} className="mt-5 space-y-4">
        <FormError error={error} />
        <Actions busy={busy} onDismiss={onDismiss} label="Confirm deletion" pendingLabel="Deleting…" destructive />
      </form>
    </Dialog>
  )
}
