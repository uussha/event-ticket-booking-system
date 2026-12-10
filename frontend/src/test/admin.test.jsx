import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeEvent, mockFetch, renderAdmin, renderCustomer } from './customer-fixtures.jsx'

const startsAt = '2031-06-17T20:15'

async function openCreate(user) {
  await user.click(screen.getByRole('button', { name: 'Create Event', exact: true }))
  return within(await screen.findByRole('dialog', { name: 'Create event' }))
}

async function openEventAction(user, action, title) {
  const card = within(await screen.findByRole('article', { name: 'Evening Jazz' }))
  await user.click(card.getByRole('button', { name: action }))
  return within(await screen.findByRole('dialog', { name: title }))
}

async function fillEventForm(user, dialog) {
  for (const [label, value] of [
    ['Event code', 'EVT-014'], ['Event name', 'Summer Concert'], ['Venue', 'City Hall'],
    ['Category', 'Concert'], ['Ticket price', '24.50'], ['Available seats', '15'],
  ]) {
    await user.type(dialog.getByLabelText(label), value)
  }
  fireEvent.change(dialog.getByLabelText('Date and time'), { target: { value: startsAt } })
}

describe('Admin Dashboard', () => {
  it('loads upcoming event details and management actions with the admin token', async () => {
    const event = makeEvent()
    let finish
    const fetch = mockFetch().mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const token = renderAdmin()

    expect(screen.getByRole('status')).toHaveTextContent('Loading events')
    finish(Response.json([event]))
    const card = within(await screen.findByRole('article', { name: event.name }))
    for (const detail of [event.event_code, event.category, event.venue, '19.99', '4 seats available']) {
      expect(card.getByText(detail)).toBeVisible()
    }
    expect(card.getByRole('time')).toHaveAttribute('datetime', event.starts_at)
    for (const label of ['Edit Event', 'Delete Event', 'Add Seats']) {
      expect(card.getByRole('button', { name: label })).toBeEnabled()
    }
    expect(card.queryByRole('button', { name: 'Book Tickets' })).not.toBeInTheDocument()
    expect(fetch.mock.calls[0][0]).toBe('/api/events')
    expect(new Headers(fetch.mock.calls[0][1].headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  it('shows an error, retries the list, and handles an empty list', async () => {
    mockFetch()
      .mockResolvedValueOnce(Response.json({ detail: 'Events are unavailable.' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([]))
    const user = userEvent.setup()
    renderAdmin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Events are unavailable.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No upcoming events')).toBeVisible()
  })

  it('keeps a customer using the direct admin URL out of management', async () => {
    mockFetch().mockResolvedValueOnce(Response.json([makeEvent()]))
    renderCustomer('/admin')

    expect(await screen.findByRole('heading', { name: 'Explore Events' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create Event' })).not.toBeInTheDocument()
  })

  it('validates required event fields, price precision, and whole nonnegative seats', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([]))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openCreate(user)
    await user.type(dialog.getByLabelText('Ticket price'), '12.001')
    await user.type(dialog.getByLabelText('Available seats'), '-1.5')

    await user.click(dialog.getByRole('button', { name: 'Create event' }))

    expect(dialog.getByLabelText('Event code')).toHaveAccessibleDescription(/required/i)
    expect(dialog.getByLabelText('Event name')).toHaveAccessibleDescription(/required/i)
    expect(dialog.getByLabelText('Date and time')).toHaveAccessibleDescription(/valid local date and time/i)
    expect(dialog.getByLabelText('Ticket price')).toHaveAccessibleDescription(/up to two decimal places/i)
    expect(dialog.getByLabelText('Available seats')).toHaveAccessibleDescription(/nonnegative whole number/i)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('creates an event with a local date converted to UTC and a decimal-string price, then reloads', async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ id: 14 }, { status: 201 }))
      .mockResolvedValueOnce(Response.json([makeEvent({ id: 14, name: 'Summer Concert' })]))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openCreate(user)
    await fillEventForm(user, dialog)

    await user.click(dialog.getByRole('button', { name: 'Create event' }))

    expect(await screen.findByText('Event created.')).toBeVisible()
    expect(await screen.findByRole('article', { name: 'Summer Concert' })).toBeVisible()
    const [url, request] = fetch.mock.calls[1]
    expect(url).toBe('/api/events')
    expect(request.method).toBe('POST')
    expect(JSON.parse(request.body)).toEqual({
      event_code: 'EVT-014', name: 'Summer Concert', venue: 'City Hall', category: 'Concert',
      starts_at: new Date(startsAt).toISOString(), ticket_price: '24.50', seats_available: 15,
    })
    expect(fetch.mock.calls[2][0]).toBe('/api/events')
  })

  it('displays a duplicate-code conflict without losing entered values', async () => {
    const message = 'An event with this event code already exists.'
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ detail: message }, { status: 409 }))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openCreate(user)
    await fillEventForm(user, dialog)

    await user.click(dialog.getByRole('button', { name: 'Create event' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent(message)
    expect(dialog.getByLabelText('Event code')).toHaveValue('EVT-014')
    expect(dialog.getByRole('button', { name: 'Create event' })).toBeEnabled()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('prefills local edit values and sends the seat version without truncating the unchanged timestamp', async () => {
    const event = makeEvent({ seat_version: 4, starts_at: '2031-06-17T04:22:38.123456Z' })
    const updated = { ...event, ticket_price: '28.30', seats_available: 8, seat_version: 5 }
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([event]))
      .mockResolvedValueOnce(Response.json(updated))
      .mockResolvedValueOnce(Response.json([updated]))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openEventAction(user, 'Edit Event', 'Edit event')
    const date = new Date(event.starts_at)
    const part = (value) => String(value).padStart(2, '0')
    const localDate = `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`
    expect(dialog.getByLabelText('Date and time')).toHaveValue(localDate)
    expect(dialog.getByLabelText('Event name')).toHaveValue(event.name)
    expect(dialog.getByLabelText('Available seats').value).toBe('4')

    await user.clear(dialog.getByLabelText('Ticket price'))
    await user.type(dialog.getByLabelText('Ticket price'), '28.30')
    fireEvent.change(dialog.getByLabelText('Available seats'), { target: { value: '8' } })
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Event updated.')).toBeVisible()
    expect(await screen.findByText('8 seats available')).toBeVisible()
    const [url, request] = fetch.mock.calls[1]
    expect(url).toBe('/api/events/3?expected_seat_version=4')
    expect(request.method).toBe('PUT')
    const { id, seat_version, ...details } = event
    expect(JSON.parse(request.body)).toEqual({ ...details, ticket_price: '28.30', seats_available: 8 })
  })

  it('refreshes stale inventory, then uses the refreshed seat version on the next edit', async () => {
    const stale = makeEvent({ seat_version: 1 })
    const current = makeEvent({ seat_version: 2, seats_available: 2 })
    const message = 'Seat availability changed. Reload the event and retry.'
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([stale]))
      .mockResolvedValueOnce(Response.json({ detail: message }, { status: 409 }))
      .mockResolvedValueOnce(Response.json([current]))
      .mockResolvedValueOnce(Response.json(current))
      .mockResolvedValueOnce(Response.json([current]))
    const user = userEvent.setup()
    renderAdmin()
    const first = await openEventAction(user, 'Edit Event', 'Edit event')
    await user.click(first.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(await screen.findByText('2 seats available')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const second = await openEventAction(user, 'Edit Event', 'Edit event')
    expect(second.getByLabelText('Available seats').value).toBe('2')
    await user.click(second.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Event updated.')).toBeVisible()
    expect(fetch.mock.calls[3][0]).toBe('/api/events/3?expected_seat_version=2')
  })

  it('requires confirmation before deleting and refreshes after deletion', async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json([]))
    const user = userEvent.setup()
    renderAdmin()
    const first = await openEventAction(user, 'Delete Event', 'Delete event?')
    expect(first.getByRole('button', { name: 'Keep event' })).toHaveFocus()
    await user.click(first.getByRole('button', { name: 'Keep event' }))
    expect(fetch).toHaveBeenCalledTimes(1)

    const second = await openEventAction(user, 'Delete Event', 'Delete event?')
    await user.click(second.getByRole('button', { name: 'Confirm deletion' }))

    expect(await screen.findByText('Event deleted.')).toBeVisible()
    expect(await screen.findByText('No upcoming events')).toBeVisible()
    expect(fetch.mock.calls[1][0]).toBe('/api/events/3')
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'DELETE', body: undefined })
  })

  it('explains a booking-history conflict and keeps the event visible', async () => {
    const message = 'Events with booking history cannot be deleted.'
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockResolvedValueOnce(Response.json({ detail: message }, { status: 409 }))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openEventAction(user, 'Delete Event', 'Delete event?')
    await user.click(dialog.getByRole('button', { name: 'Confirm deletion' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('article', { name: 'Evening Jazz' })).toBeVisible()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('validates seats, sends one positive integer request, and refreshes inventory', async () => {
    let complete
    const pending = new Promise((resolve) => { complete = resolve })
    const updated = makeEvent({ seats_available: 7, seat_version: 1 })
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json([updated]))
    const user = userEvent.setup()
    renderAdmin()
    const dialog = await openEventAction(user, 'Add Seats', 'Add seats')
    const input = dialog.getByLabelText('Seats to add')
    const submit = dialog.getByRole('button', { name: 'Add seats' })

    for (const value of ['0', '-1', '1.5', '']) {
      fireEvent.change(input, { target: { value } })
      await user.click(submit)
      expect(input).toHaveAccessibleDescription(/positive whole number/i)
    }
    expect(fetch).toHaveBeenCalledTimes(1)

    fireEvent.change(input, { target: { value: '3' } })
    await user.click(submit)
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.form)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][0]).toBe('/api/events/3/add-seats')
    expect(fetch.mock.calls[1][1].method).toBe('POST')
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ seats: 3 })

    await act(async () => complete(Response.json(updated)))
    expect(await screen.findByText('Added 3 seats to Evening Jazz.')).toBeVisible()
    expect(await screen.findByText('7 seats available')).toBeVisible()
  })
})
