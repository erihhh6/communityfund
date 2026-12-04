import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Address from '../components/Address'
import CampaignImage from '../components/CampaignImage'
import Countdown from '../components/Countdown'
import ProgressBar from '../components/ProgressBar'
import StateBadge from '../components/StateBadge'
import TxAction from '../components/TxAction'
import { useCampaign } from '../hooks/useCampaign'
import { useTransaction } from '../hooks/useTransaction'
import { useWallet } from '../hooks/useWallet'
import { STATE, progressPercent, sameAddress } from '../lib/contracts'
import { formatDate, formatEth, parseEth } from '../lib/format'

const HISTORY_LABELS = { Contributed: 'Donație', Withdrawn: 'Retragere', Refunded: 'Refund' }
const QUICK_AMOUNTS = ['0.01', '0.1', '0.5', '1']

function DonatePanel({ campaign, contract, onDone }) {
  const [amount, setAmount] = useState('0.1')
  const value = parseEth(amount)

  // Două feluri de a trimite ETH: apel de funcție și transfer simplu către adresa contractului.
  const donate = useTransaction(value ? { contract, method: 'contribute', value } : null, { onConfirmed: onDone })
  const transfer = useTransaction(value ? { to: campaign.address, value } : null, { onConfirmed: onDone })

  return (
    <section className="panel">
      <h2>Donează</h2>
      <label className="field">
        <span>Sumă (ETH)</span>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
        {amount && !value && <small className="field__error">Introdu o sumă mai mare decât 0.</small>}
      </label>
      <div className="chips">
        {QUICK_AMOUNTS.map((quick) => (
          <button key={quick} type="button" className="chip" onClick={() => setAmount(quick)}>
            {quick}
          </button>
        ))}
      </div>

      <TxAction tx={donate} label="Donează" description="Apelează contribute() pe contractul campaniei." />
      <TxAction
        tx={transfer}
        label="Transfer direct"
        variant="secondary"
        description="Trimite ETH direct la adresa campaniei (sendTransaction); contractul îl primește prin receive()."
      />
    </section>
  )
}

function History({ entries, account }) {
  return (
    <section className="history">
      <h2>
        Istoric{' '}
        <span className="live" title="Se actualizează singur din events">
          live
        </span>
      </h2>
      {entries.length === 0 ? (
        <p className="muted">Nicio donație încă.</p>
      ) : (
        <ul className="history__list">
          {entries.map((entry) => (
            <li key={entry.id} className={`history__item history__item--${entry.type}`}>
              <span className="history__type">{HISTORY_LABELS[entry.type]}</span>
              <span>
                <Address value={entry.account} />
                {sameAddress(entry.account, account) && <span className="tag">tu</span>}
              </span>
              <strong className="history__amount">
                {entry.type === 'Contributed' ? '+' : '−'}
                {formatEth(entry.amount)} ETH
              </strong>
              <span className="muted history__time">
                {entry.timestamp ? formatDate(entry.timestamp) : `bloc #${entry.blockNumber}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function CampaignDetails() {
  const { address } = useParams()
  const { account, wrongNetwork } = useWallet()
  const { campaign, contract, history, myContribution, myNftId, loading, error, refresh } = useCampaign(address)

  const isCreator = Boolean(campaign) && sameAddress(account, campaign.creator)
  const goalReached = Boolean(campaign) && campaign.raised >= campaign.goal
  const canWithdraw = isCreator && goalReached && !campaign.withdrawn
  const canRefund = campaign?.state === STATE.Failed && myContribution > 0n

  // La nivelul paginii, ca statusul să rămână vizibil și după ce butonul nu mai e valabil.
  const withdrawTx = useTransaction(canWithdraw ? { contract, method: 'withdraw' } : null, { onConfirmed: refresh })
  const refundTx = useTransaction(canRefund ? { contract, method: 'refund' } : null, { onConfirmed: refresh })

  if (loading) return <p className="muted">Se încarcă campania…</p>
  if (error) {
    return (
      <div className="banner banner--error banner--inline">
        {error} <Link to="/">Înapoi la campanii</Link>
      </div>
    )
  }
  if (!campaign) return null

  const percent = progressPercent(campaign)
  const isActive = campaign.state === STATE.Active

  return (
    <div className="details">
      <Link to="/" className="back">
        ← Toate campaniile
      </Link>

      <div className="details__grid">
        <article className="details__main">
          <CampaignImage uri={campaign.imageURI} title={campaign.title} className="details__image" />
          <div className="card__tags">
            <StateBadge state={campaign.state} />
            {isActive && goalReached && <span className="tag tag--success">Ținta atinsă</span>}
            {campaign.withdrawn && <span className="tag">Fonduri retrase</span>}
          </div>
          <h1>{campaign.title}</h1>
          <p className="details__description">{campaign.description || 'Fără descriere.'}</p>

          <dl className="facts">
            <div>
              <dt>Creator</dt>
              <dd>
                <Address value={campaign.creator} />
                {isCreator && <span className="tag">tu</span>}
              </dd>
            </div>
            <div>
              <dt>Contract</dt>
              <dd>
                <Address value={campaign.address} />
              </dd>
            </div>
            <div>
              <dt>Termen</dt>
              <dd>{formatDate(campaign.deadline)}</dd>
            </div>
          </dl>

          <History entries={history} account={account} />
        </article>

        <aside className="details__side">
          <section className="panel">
            <p className="amount">
              <strong>{formatEth(campaign.raised)} ETH</strong>
              <span className="muted"> strânși din {formatEth(campaign.goal)} ETH</span>
            </p>
            <ProgressBar percent={percent} />
            <div className="stats">
              <div>
                <strong>{percent}%</strong>
                <span className="muted">din țintă</span>
              </div>
              <div>
                <strong>{campaign.backersCount}</strong>
                <span className="muted">{campaign.backersCount === 1 ? 'donator' : 'donatori'}</span>
              </div>
              <div>
                <strong>
                  <Countdown campaign={campaign} onExpire={() => refresh().catch(() => {})} endedText="—" />
                </strong>
                <span className="muted">{isActive ? 'rămas' : 'încheiată'}</span>
              </div>
            </div>
          </section>

          {!account ? (
            <p className="hint">Conectează portofelul ca să donezi sau să-ți vezi contribuția.</p>
          ) : (
            <section className="panel">
              <h2>Contul tău</h2>
              <dl className="facts facts--compact">
                <div>
                  <dt>Contribuția mea</dt>
                  <dd>{formatEth(myContribution)} ETH</dd>
                </div>
                <div>
                  <dt>NFT Supporter</dt>
                  <dd>{myNftId != null ? `Da, #${myNftId}` : 'Nu (îl primești la prima donație)'}</dd>
                </div>
              </dl>
            </section>
          )}

          {account && !wrongNetwork && isActive && (
            <DonatePanel campaign={campaign} contract={contract} onDone={refresh} />
          )}

          {(canWithdraw || withdrawTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Retrage fondurile</h2>
              <p>
                {canWithdraw
                  ? `Ținta a fost atinsă. Poți retrage ${formatEth(campaign.raised)} ETH în portofelul tău.`
                  : 'Fondurile au fost transferate în portofelul tău.'}
              </p>
              <TxAction tx={withdrawTx} label="Retrage" />
            </section>
          )}

          {(canRefund || refundTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Recuperează banii</h2>
              <p>
                {canRefund
                  ? `Campania a expirat fără să atingă ținta. Îți poți lua înapoi ${formatEth(myContribution)} ETH.`
                  : 'Contribuția ta a fost returnată în portofel.'}
              </p>
              <TxAction tx={refundTx} label="Refund" />
            </section>
          )}

          {isCreator && isActive && !goalReached && (
            <p className="hint">Ești creatorul campaniei. Poți retrage banii după ce ținta e atinsă.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
