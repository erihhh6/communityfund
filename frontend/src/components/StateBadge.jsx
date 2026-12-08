import { STATE_LABELS } from '../lib/contracts'

// Same order as `enum State`: Funding, InProgress, Completed, Failed, Cancelled
const VARIANTS = ['active', 'progress', 'success', 'failed', 'cancelled']

export default function StateBadge({ state }) {
  return <span className={`badge badge--${VARIANTS[state]}`}>{STATE_LABELS[state]}</span>
}
