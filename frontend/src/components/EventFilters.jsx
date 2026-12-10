import { useState } from 'react'
import { priceCents } from '../money.js'

function localBoundary(value, endOfDay = false) {
  // Include the final microsecond of the selected day in the API's inclusive range.
  const time = endOfDay ? '23:59:59.999' : '00:00:00.000'
  const date = new Date(`${value}T${time}`)
  if (Number.isNaN(date.getTime())) return ''
  const iso = date.toISOString()
  return endOfDay ? iso.replace('Z', '999Z') : iso
}

function FilterField({ name, label, type = 'text', inputMode, error }) {
  const id = `filter-${name}`
  return (
    <div className="min-w-0">
      <label className="form-label" htmlFor={id}>{label}</label>
      <input
        id={id} name={name} type={type} inputMode={inputMode} className="form-input"
        aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  )
}

export default function EventFilters({ onSearch }) {
  const [errors, setErrors] = useState({})

  function search(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]))
    const problems = {}
    const from = values.date_from ? localBoundary(values.date_from) : ''
    const to = values.date_to ? localBoundary(values.date_to, true) : ''
    const min = values.min_price ? priceCents(values.min_price) : null
    const max = values.max_price ? priceCents(values.max_price) : null

    if ((values.date_from && !from) || form.elements.date_from.validity.badInput) {
      problems.date_from = 'Enter a valid start date.'
    }
    if ((values.date_to && !to) || form.elements.date_to.validity.badInput) {
      problems.date_to = 'Enter a valid end date.'
    }
    if (from && to && Date.parse(from) > Date.parse(to)) {
      problems.date_to = 'End date must be on or after the start date.'
    }
    if (values.min_price && min === null) problems.min_price = 'Enter a non-negative price with up to two decimal places.'
    if (values.max_price && max === null) problems.max_price = 'Enter a non-negative price with up to two decimal places.'
    if (min !== null && max !== null && min > max) {
      problems.max_price = 'Maximum price must be at least the minimum price.'
    }
    setErrors(problems)
    if (Object.keys(problems).length) return

    const filters = { ...values, date_from: from, date_to: to }
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ''))
    onSearch(query.toString())
  }

  function clear(event) {
    event.currentTarget.form.reset()
    setErrors({})
    onSearch('')
  }

  return (
    <form noValidate aria-labelledby="filters-title" onSubmit={search} className="space-y-4 rounded-2xl border border-indigo-100 bg-white p-5">
      <h2 id="filters-title" className="text-base font-semibold text-slate-950">Search and filter</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <FilterField name="name" label="Event name" />
        <FilterField name="venue" label="Venue" />
        <FilterField name="category" label="Category" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FilterField name="date_from" label="From date" type="date" error={errors.date_from} />
        <FilterField name="date_to" label="To date" type="date" error={errors.date_to} />
        <FilterField name="min_price" label="Minimum price" inputMode="decimal" error={errors.min_price} />
        <FilterField name="max_price" label="Maximum price" inputMode="decimal" error={errors.max_price} />
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="primary-button sm:w-auto">Search events</button>
        <button type="button" className="sign-out" onClick={clear}>Clear filters</button>
      </div>
    </form>
  )
}
