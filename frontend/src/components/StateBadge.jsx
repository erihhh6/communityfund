import { STATE_LABELS } from '../lib/contracts'

const VARIANTS = ['active', 'success', 'failed']

export default function StateBadge({ state }) {
  return <span className={`badge badge--${VARIANTS[state]}`}>{STATE_LABELS[state]}</span>
}
