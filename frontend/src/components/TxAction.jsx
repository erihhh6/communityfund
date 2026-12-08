import GasEstimate from './GasEstimate'
import TxStatus from './TxStatus'

/** A transaction button, with the gas estimate below it and the transaction status after sending. */
export default function TxAction({ tx, label, variant = 'primary', description }) {
  // After confirmation the request may disappear (e.g. funds were withdrawn): only the status remains.
  const finished = tx.status === 'confirmed' && !tx.ready

  return (
    <div className="tx-action">
      {!finished && (
        <button type="button" className={`btn btn--${variant}`} onClick={tx.send} disabled={!tx.ready || tx.busy}>
          {tx.busy ? 'Se procesează…' : label}
        </button>
      )}
      {description && !finished && <p className="tx-action__description muted">{description}</p>}
      {!tx.busy && !finished && <GasEstimate tx={tx} />}
      <TxStatus tx={tx} />
    </div>
  )
}
