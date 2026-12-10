import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeEvent, mockFetch, renderCustomer } from './customer-fixtures.jsx'

describe('event search and filters', () => {
  it('combines all filters in one API request with inclusive local dates and exact prices', async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([makeEvent({ name: 'Jazz Workshop' })]))
    const user = userEvent.setup()
    renderCustomer()

    await user.type(screen.getByLabelText('Event name'), 'Jazz')
    await user.type(screen.getByLabelText('Venue'), 'Riverside')
    await user.type(screen.getByLabelText('Category'), 'Concert')
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2031-03-09' } })
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2031-03-10' } })
    await user.type(screen.getByLabelText('Minimum price'), '10.25')
    await user.type(screen.getByLabelText('Maximum price'), '29.99')
    await user.click(screen.getByRole('button', { name: 'Search events' }))

    expect(await screen.findByRole('article', { name: 'Jazz Workshop' })).toBeVisible()
    const url = new URL(fetch.mock.calls[1][0], 'http://eventhub.test')
    expect(url.pathname).toBe('/api/events/search')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      name: 'Jazz', venue: 'Riverside', category: 'Concert',
      date_from: new Date(2031, 2, 9).toISOString(),
      date_to: new Date(2031, 2, 10, 23, 59, 59, 999).toISOString().replace('Z', '999Z'),
      min_price: '10.25', max_price: '29.99',
    })
  })

  it('rejects reversed ranges before sending a search', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([]))
    const user = userEvent.setup()
    renderCustomer()

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2031-03-15' } })
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2031-03-10' } })
    await user.type(screen.getByLabelText('Minimum price'), '25.00')
    await user.type(screen.getByLabelText('Maximum price'), '24.99')
    await user.click(screen.getByRole('button', { name: 'Search events' }))

    expect(screen.getByLabelText('To date')).toHaveAccessibleDescription('End date must be on or after the start date.')
    expect(screen.getByLabelText('Maximum price')).toHaveAccessibleDescription('Maximum price must be at least the minimum price.')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects negative and fractional-cent prices before searching', async () => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json([]))
    const user = userEvent.setup()
    renderCustomer()

    await user.type(screen.getByLabelText('Minimum price'), '-2')
    await user.type(screen.getByLabelText('Maximum price'), '2.999')
    await user.click(screen.getByRole('button', { name: 'Search events' }))

    expect(screen.getByLabelText('Minimum price')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Maximum price')).toHaveAttribute('aria-invalid', 'true')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('explains when no events match and clears filters back to upcoming events', async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([makeEvent()]))
    const user = userEvent.setup()
    renderCustomer()

    await user.type(screen.getByLabelText('Event name'), 'Nothing nearby')
    await user.click(screen.getByRole('button', { name: 'Search events' }))
    expect(await screen.findByText('No events match your filters')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByLabelText('Event name')).toHaveValue('')
    expect(await screen.findByRole('article', { name: 'Evening Jazz' })).toBeVisible()
    expect(fetch.mock.calls[2][0]).toBe('/api/events')
  })

  it('keeps the current results when a cleared search finishes late', async () => {
    let finishSearch
    const search = new Promise((resolve) => { finishSearch = resolve })
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json([]))
      .mockReturnValueOnce(search)
      .mockResolvedValueOnce(Response.json([makeEvent()]))
    const user = userEvent.setup()
    renderCustomer()

    await user.type(screen.getByLabelText('Event name'), 'Old search')
    await user.click(screen.getByRole('button', { name: 'Search events' }))
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('article', { name: 'Evening Jazz' })).toBeVisible()
    expect(fetch.mock.calls[1][1].signal.aborted).toBe(true)

    await act(async () => finishSearch(Response.json([makeEvent({ name: 'Stale result' })])))
    expect(screen.getByRole('article', { name: 'Evening Jazz' })).toBeVisible()
    expect(screen.queryByText('Stale result')).not.toBeInTheDocument()
  })
})
