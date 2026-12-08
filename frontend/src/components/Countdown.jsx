import { useEffect, useEffectEvent } from 'react'
import { useNow } from '../hooks/useNow'
import { STATE, secondsLeft } from '../lib/contracts'
import { formatTimeLeft } from '../lib/format'

/** Time left until the deadline. When it hits 0, requests a campaign reload (the state has changed). */
export default function Countdown({ campaign, onExpire, endedText = 'Încheiată' }) {
  const now = useNow()
  const remaining = secondsLeft(campaign, now)
  const justExpired = remaining === 0 && campaign.state === STATE.Active

  // Only the moment of expiry matters; `onExpire` is a new function on every parent render.
  const notifyExpired = useEffectEvent(() => onExpire?.())
  useEffect(() => {
    if (justExpired) notifyExpired()
  }, [justExpired])

  if (campaign.state !== STATE.Active) return <span>{endedText}</span>
  return <span>{formatTimeLeft(remaining)}</span>
}
