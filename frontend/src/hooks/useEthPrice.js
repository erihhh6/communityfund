import { useEffect, useState } from 'react'
import { describeError } from '../lib/errors'
import { useContracts } from './useContracts'

// Chainlink ETH/USD updates every hour or on a 0.5% move; once a minute is plenty for display.
const REFRESH_MS = 60_000

// The oracle's own errors explain themselves; anything else (node down, old factory) gets a generic message.
const PRICE_ERRORS = ['InvalidPrice', 'StalePrice', 'InvalidPriceFeed']
function unavailableReason(err) {
  const described = describeError(err)
  return PRICE_ERRORS.includes(described.name)
    ? described.message
    : 'Prețul ETH/USD de la oracolul Chainlink nu poate fi citit acum, deci ținta se poate da doar în ETH.'
}

/**
 * ETH/USD price from the factory's Chainlink feed (`latestPrice()`), re-read every minute.
 *
 *   price:   { price: bigint, decimals: number }, or null while loading or when unavailable;
 *   status:  'loading' | 'ready' | 'unavailable' (the call reverted: stale or invalid price, no feed);
 *   reason:  why it is unavailable, in Romanian (decoded custom error).
 *
 * When there is no price, the interface simply hides the USD values.
 */
export function useEthPrice() {
  const { factory, blockTag } = useContracts()

  // The price remembers which factory (network) it was read from: after a network switch, the old one is not shown.
  const [data, setData] = useState({ factory: null, price: null, reason: null })
  const loaded = Boolean(factory) && data.factory === factory
  const price = loaded ? data.price : null
  const status = !loaded ? 'loading' : price ? 'ready' : 'unavailable'
  const reason = loaded ? data.reason : null

  useEffect(() => {
    if (!factory) return
    let ignore = false
    const read = () =>
      factory
        .latestPrice({ blockTag })
        .then(([value, decimals]) => ({ factory, price: { price: value, decimals: Number(decimals) }, reason: null }))
        .catch((err) => ({ factory, price: null, reason: unavailableReason(err) }))
        .then((result) => !ignore && setData(result))

    read()
    const id = setInterval(read, REFRESH_MS)
    return () => {
      ignore = true
      clearInterval(id)
    }
  }, [factory, blockTag])

  return { price, status, reason }
}
