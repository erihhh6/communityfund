import GasEstimate from './GasEstimate'
import TxStatus from './TxStatus'

/** Butonul unei tranzacții, cu estimarea gas-ului dedesubt și starea tranzacției după trimitere. */
export default function TxAction({ tx, label, variant = 'primary', description }) {
  // După confirmare, cererea poate dispărea (ex. banii au fost retrași): rămâne doar statusul.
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
