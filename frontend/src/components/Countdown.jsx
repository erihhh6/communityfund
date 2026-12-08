import { useCountdown } from '../hooks/useCountdown'
import { formatTimeLeft } from '../lib/format'

/** Time left until `until` (a chain timestamp). When it hits 0, calls `onExpire` (the state has changed). */
export default function Countdown({ campaign, until, onExpire, endedText = 'Încheiată' }) {
  const remaining = useCountdown(campaign, until, onExpire)
  return <span>{remaining == null ? endedText : formatTimeLeft(remaining)}</span>
}
