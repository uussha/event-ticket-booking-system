export function priceCents(value) {
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0'))
}

export function formatCents(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}
