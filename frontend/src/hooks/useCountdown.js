import { useEffect, useEffectEvent } from 'react'
import { secondsUntil } from '../lib/contracts'
import { useNow } from './useNow'

/**
 * Seconds left until `until` (a chain timestamp), on the chain's clock as of the campaign's last read,
 * ticking locally. null when `until` is 0 (nothing to count down to).
 *
 * When it reaches 0, calls `onExpire`: the campaign's state changes lazily, with no transaction,
 * so it has to be read again.
 */
export function useCountdown(campaign, until, onExpire) {
  const now = useNow()
  const remaining = until > 0 ? secondsUntil(campaign, until, now) : null

  // Only the moment of expiry matters; `onExpire` is a new function on every parent render.
  const notifyExpired = useEffectEvent(() => onExpire?.())
  const expiredAt = remaining === 0 ? until : null
  useEffect(() => {
    if (expiredAt != null) notifyExpired()
  }, [expiredAt])

  return remaining
}
