import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeEvent, mockFetch, renderCustomer } from './customer-fixtures.jsx'

function makeBooking(fields = {}) {
  return {
    id: 70,
    event_id: 3,
    tickets: 2,
    total_price: '39.98',
    booked_at: new Date(Date.now() - 300000).toISOString(),
    status: 'confirmed',
    event: makeEvent({ ticket_price: '75.00', seats_available: 2 }),
    ...fields,
  }
}

async function openCancellation(user) {
  const card = within(await screen.findByRole('article', { name: 'Evening Jazz' }))
  await user.click(card.getByRole('button', { name: 'Cancel Booking' }))
  return within(await screen.findByRole('dialog', { name: 'Cancel booking?' }))
}

describe('My Bookings', () => {
  it('loads the caller’s bookings with event details, historical totals, dates and eligible actions', async () => {
    const confirmed = makeBooking()
    const cancelledEvent = makeEvent({ id: 4, name: 'Gallery Talk' })
    const pastEvent = makeEvent({ id: 5, name: 'Old Concert', starts_at: new Date(Date.now() - 60000).toISOString() })
    const fetch = mockFetch().mockResolvedValue(Response.json([
      confirmed,
      makeBooking({ id: 71, event_id: 4, event: cancelledEvent, status: 'cancelled' }),
      makeBooking({ id: 72, event_id: 5, event: pastEvent }),
    ]))
    const token = renderCustomer('/bookings')

    const card = within(await screen.findByRole('article', { name: 'Evening Jazz' }))
    for (const detail of ['EVT-003', 'Riverside Hall', 'Concert', '2 tickets', '39.98', 'Confirmed']) {
      expect(card.getByText(detail)).toBeVisible()
    }
    expect(card.queryByText('75.00')).not.toBeInTheDocument()
    expect(card.getAllByRole('time').map((element) => element.dateTime)).toEqual([
      confirmed.event.starts_at, confirmed.booked_at,
    ])
    expect(card.getByRole('button', { name: 'Cancel Booking' })).toBeEnabled()
    const cancelled = within(screen.getByRole('article', { name: 'Gallery Talk' }))
    expect(cancelled.getByText('Cancelled')).toBeVisible()
    expect(cancelled.queryByRole('button', { name: 'Cancel Booking' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: 'Old Concert' })).queryByRole('button', { name: 'Cancel Booking' }))
      .not.toBeInTheDocument()
    expect(fetch.mock.calls[0][0]).toBe('/api/bookings/me')
    expect(new Headers(fetch.mock.calls[0][1].headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  it('shows loading and a useful empty state', async () => {
    let finish
    mockFetch().mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderCustomer('/bookings')

    expect(screen.getByRole('status')).toHaveTextContent('Loading bookings')
    finish(Response.json([]))
    expect(await screen.findByText('You have no bookings yet')).toBeVisible()
  })

  it('shows a booking history error and lets the user retry', async () => {
    mockFetch()
      .mockResolvedValueOnce(Response.json({ detail: 'Booking history is temporarily unavailable.' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([makeBooking()]))
    const user = userEvent.setup()
    renderCustomer('/bookings')

    expect(await screen.findByRole('alert')).toHaveTextContent('Booking history is temporarily unavailable.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('article', { name: 'Evening Jazz' })).toBeVisible()
  })

  it('asks before cancelling and makes no request when the user keeps the booking', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([makeBooking()]))
    const user = userEvent.setup()
    renderCustomer('/bookings')
    const dialog = await openCancellation(user)

    expect(dialog.getByRole('button', { name: 'Keep booking' })).toHaveFocus()
    expect(fetch).toHaveBeenCalledTimes(1)
    await user.click(dialog.getByRole('button', { name: 'Keep booking' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel Booking' })).toHaveFocus()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('cancels only once, reloads history, and fetches restored availability when returning to Explore', async () => {
    let finish
    const pending = new Promise((resolve) => { finish = resolve })
    const cancelled = makeBooking({ status: 'cancelled', event: makeEvent({ seats_available: 4 }) })
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([makeBooking()]))
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json([cancelled]))
      .mockResolvedValueOnce(Response.json([makeEvent({ seats_available: 4 })]))
    const user = userEvent.setup()
    renderCustomer('/bookings')
    const dialog = await openCancellation(user)

    const confirm = dialog.getByRole('button', { name: 'Confirm cancellation' })
    await user.click(confirm)
    expect(confirm).toBeDisabled()
    fireEvent.submit(confirm.form)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][0]).toBe('/api/bookings/70/cancel')
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', body: undefined })

    await act(async () => finish(Response.json(cancelled)))
    expect(await screen.findByText('Booking for Evening Jazz cancelled.')).toBeVisible()
    expect(await screen.findByText('Cancelled', { exact: true })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel Booking' })).not.toBeInTheDocument()
    expect(fetch.mock.calls[2][0]).toBe('/api/bookings/me')

    await user.click(screen.getByRole('link', { name: 'Explore Events' }))
    expect(await screen.findByText('4 seats available')).toBeVisible()
    expect(fetch.mock.calls[3][0]).toBe('/api/events')
  })

  it('explains a cancellation conflict and reloads the booking status', async () => {
    const detail = 'The booking is already cancelled.'
    mockFetch()
      .mockResolvedValueOnce(Response.json([makeBooking()]))
      .mockResolvedValueOnce(Response.json({ detail }, { status: 409 }))
      .mockResolvedValueOnce(Response.json([makeBooking({ status: 'cancelled' })]))
    const user = userEvent.setup()
    renderCustomer('/bookings')
    const dialog = await openCancellation(user)

    await user.click(dialog.getByRole('button', { name: 'Confirm cancellation' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(await screen.findByText('Cancelled', { exact: true })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the confirmation open when a request fails and can be retried', async () => {
    const detail = 'Cancellation is temporarily unavailable.'
    mockFetch()
      .mockResolvedValueOnce(Response.json([makeBooking()]))
      .mockResolvedValueOnce(Response.json({ detail }, { status: 503 }))
    const user = userEvent.setup()
    renderCustomer('/bookings')
    const dialog = await openCancellation(user)

    await user.click(dialog.getByRole('button', { name: 'Confirm cancellation' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent(detail)
    expect(dialog.getByRole('button', { name: 'Confirm cancellation' })).toBeEnabled()
  })
})
