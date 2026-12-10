import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeEvent, mockFetch, renderCustomer } from './customer-fixtures.jsx'

async function openBooking(user) {
  const card = within(await screen.findByRole('article', { name: 'Evening Jazz' }))
  await user.click(card.getByRole('button', { name: 'Book Tickets' }))
  return within(await screen.findByRole('dialog', { name: 'Book tickets' }))
}

describe('ticket booking', () => {
  it('allows booking only on cards with seats and a future start time', async () => {
    mockFetch().mockResolvedValue(Response.json([
      makeEvent(),
      makeEvent({ id: 4, name: 'Sold-out concert', seats_available: 0 }),
      makeEvent({ id: 5, name: 'Past concert', starts_at: new Date(Date.now() - 60000).toISOString() }),
    ]))
    renderCustomer()

    const available = within(await screen.findByRole('article', { name: 'Evening Jazz' }))
    expect(available.getByRole('button', { name: 'Book Tickets' })).toBeEnabled()
    for (const name of ['Sold-out concert', 'Past concert']) {
      const card = within(screen.getByRole('article', { name }))
      expect(card.getByRole('button', { name: 'Book Tickets' })).toBeDisabled()
    }
  })

  it('rejects nonpositive, fractional, excessive, and missing quantities before a request', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([makeEvent()]))
    const user = userEvent.setup()
    renderCustomer()
    const dialog = await openBooking(user)

    for (const value of ['0', '-1', '1.5', '5', '']) {
      fireEvent.change(dialog.getByLabelText('Ticket quantity'), { target: { value } })
      await user.click(dialog.getByRole('button', { name: 'Confirm booking' }))
      expect(dialog.getByLabelText('Ticket quantity')).toHaveAccessibleDescription(/whole number from 1 to 4/i)
    }
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('shows the exact estimate, submits once, and reloads seats after booking', async () => {
    let finish
    const pending = new Promise((resolve) => { finish = resolve })
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json([makeEvent({ seats_available: 2 })]))
    const user = userEvent.setup()
    renderCustomer()
    const dialog = await openBooking(user)
    fireEvent.change(dialog.getByLabelText('Ticket quantity'), { target: { value: '2' } })
    expect(dialog.getByText('39.98')).toBeVisible()

    const confirm = dialog.getByRole('button', { name: 'Confirm booking' })
    await user.click(confirm)
    expect(confirm).toBeDisabled()
    fireEvent.submit(confirm.form)
    expect(fetch).toHaveBeenCalledTimes(2)
    const [url, request] = fetch.mock.calls[1]
    expect(url).toBe('/api/events/3/book')
    expect(request.method).toBe('POST')
    expect(JSON.parse(request.body)).toEqual({ tickets: 2 })

    await act(async () => finish(Response.json({ id: 70, tickets: 2 }, { status: 201 })))
    expect(await screen.findByText('Booked 2 tickets for Evening Jazz.')).toBeVisible()
    expect(await screen.findByText('2 seats available')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetch.mock.calls[2][0]).toBe('/api/events')
  })

  it('shows an inventory conflict and refreshes the active search', async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockResolvedValueOnce(Response.json({ detail: 'There are not enough seats available.' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json([makeEvent({ seats_available: 0 })]))
    const user = userEvent.setup()
    renderCustomer()
    await user.type(screen.getByLabelText('Event name'), 'Jazz')
    await user.click(screen.getByRole('button', { name: 'Search events' }))
    const dialog = await openBooking(user)

    await user.click(dialog.getByRole('button', { name: 'Confirm booking' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('There are not enough seats available.')
    expect(await screen.findByText('Sold out')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetch.mock.calls[3][0]).toBe('/api/events/search?name=Jazz')
  })

  it('keeps the dialog open and explains a failed booking outside an inventory conflict', async () => {
    mockFetch()
      .mockResolvedValueOnce(Response.json([makeEvent()]))
      .mockResolvedValueOnce(Response.json({ detail: 'Booking service is temporarily unavailable.' }, { status: 503 }))
    const user = userEvent.setup()
    renderCustomer()
    const dialog = await openBooking(user)

    await user.click(dialog.getByRole('button', { name: 'Confirm booking' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('Booking service is temporarily unavailable.')
    expect(dialog.getByRole('button', { name: 'Confirm booking' })).toBeEnabled()
  })

  it('dismisses the dialog with Escape and restores focus to the event button', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([makeEvent()]))
    const user = userEvent.setup()
    renderCustomer()
    const button = await screen.findByRole('button', { name: 'Book Tickets' })
    await user.click(button)

    fireEvent(await screen.findByRole('dialog'), new Event('cancel', { cancelable: true }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
