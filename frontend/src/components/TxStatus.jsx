import { formatEth } from '../lib/format'
import Address from './Address'

const STEPS = ['Semnare', 'În așteptare', 'Confirmată']

// Pasul curent: 0 = semnare, 1 = minare, 2 = confirmare, 3 = gata.
function currentStep({ status, hash, receipt }) {
  if (status === 'confirmed') return 3
  if (receipt) return 2
  if (hash) return 1
  return 0
}

/** Starea unei tranzacții: semnare → pending (hash) → confirmată (bloc, gas) / eșuată / respinsă. */
export default function TxStatus({ tx }) {
  const { status, hash, receipt, error } = tx
  if (status === 'idle') return null

  const step = currentStep(tx)
  const failed = status === 'failed' || status === 'rejected'

  return (
    <div className={`tx-status tx-status--${status}`} role="status">
      <ol className="tx-steps">
        {STEPS.map((label, i) => {
          let state = 'todo'
          if (i < step) state = 'done'
          else if (i === step) state = failed ? 'failed' : 'current'
          return (
            <li key={label} className={`tx-steps__item tx-steps__item--${state}`}>
              {label}
            </li>
          )
        })}
      </ol>

      {status === 'estimating' && <p>Se verifică tranzacția…</p>}
      {status === 'signing' && <p>Confirmă tranzacția în MetaMask…</p>}
      {status === 'pending' && <p>Tranzacția a fost trimisă. Se așteaptă includerea într-un bloc…</p>}
      {hash && (
        <p className="muted">
          Hash: <Address value={hash} type="tx" />
        </p>
      )}
      {receipt && (
        <p className="muted">
          Bloc #{receipt.blockNumber} · gas folosit {receipt.gasUsed.toLocaleString('ro-RO')} · cost{' '}
          {formatEth(receipt.fee, 8)} ETH
        </p>
      )}
      {status === 'confirmed' && <p className="tx-status__result">✓ Tranzacție confirmată.</p>}
      {failed && <p className="tx-status__result">✕ {error?.message}</p>}

      {(status === 'confirmed' || failed) && (
        <button type="button" className="link-button" onClick={tx.reset}>
          Ascunde
        </button>
      )}
    </div>
  )
}
