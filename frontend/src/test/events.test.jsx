import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeEvent, mockFetch, renderCustomer } from './customer-fixtures.jsx'

describe('Explore Events', () => {
  it('displays the upcoming events from the authenticated API with their required details', async () => {
    const event = makeEvent()
    const fetch = mockFetch().mockResolvedValue(Response.json([event]))
    const token = renderCustomer()

    const card = within(await screen.findByRole('article', { name: event.name }))
    for (const detail of [event.event_code, event.category, event.venue, '19.99', '4 seats available']) {
      expect(card.getByText(detail)).toBeVisible()
    }
    expect(card.getByRole('time')).toHaveAttribute('datetime', event.starts_at)
    expect(card.getByText('Available', { exact: true })).toBeVisible()
    expect(fetch.mock.calls[0][0]).toBe('/api/events')
    expect(new Headers(fetch.mock.calls[0][1].headers).get('Authorization')).toBe(`Bearer ${token}`)
  })

  it('labels sold-out and already-started events separately', async () => {
    const soldOut = makeEvent({ seats_available: 0 })
    const started = makeEvent({ id: 4, name: 'Morning Match', starts_at: new Date(Date.now() - 60000).toISOString() })
    mockFetch().mockResolvedValue(Response.json([soldOut, started]))
    renderCustomer()

    expect(within(await screen.findByRole('article', { name: soldOut.name })).getByText('Sold out')).toBeVisible()
    expect(within(screen.getByRole('article', { name: started.name })).getByText('Already started')).toBeVisible()
  })

  it('shows a loading state followed by a useful empty state', async () => {
    let finish
    mockFetch().mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderCustomer()

    expect(screen.getByRole('status')).toHaveTextContent('Loading events')
    finish(Response.json([]))
    expect(await screen.findByText('No upcoming events')).toBeVisible()
  })

  it('shows API errors and retries the event request', async () => {
    mockFetch()
      .mockResolvedValueOnce(Response.json({ detail: 'Events are temporarily unavailable.' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([makeEvent()]))
    const user = userEvent.setup()
    renderCustomer()

    expect(await screen.findByRole('alert')).toHaveTextContent('Events are temporarily unavailable.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('article', { name: 'Evening Jazz' })).toBeVisible()
  })
})
