import { useEffect, useEffectEvent } from 'react'
import { useNow } from '../hooks/useNow'
import { STATE, secondsLeft } from '../lib/contracts'
import { formatTimeLeft } from '../lib/format'

/** Timpul rămas până la termen. Când ajunge la 0, cere recitirea campaniei (starea s-a schimbat). */
export default function Countdown({ campaign, onExpire, endedText = 'Încheiată' }) {
  const now = useNow()
  const remaining = secondsLeft(campaign, now)
  const justExpired = remaining === 0 && campaign.state === STATE.Active

  // Doar momentul expirării contează; `onExpire` e o funcție nouă la fiecare randare a părintelui.
  const notifyExpired = useEffectEvent(() => onExpire?.())
  useEffect(() => {
    if (justExpired) notifyExpired()
  }, [justExpired])

  if (campaign.state !== STATE.Active) return <span>{endedText}</span>
  return <span>{formatTimeLeft(remaining)}</span>
}
