export default function ProgressBar({ percent }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={`progress__fill${percent >= 100 ? ' progress__fill--done' : ''}`}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </div>
  )
}
