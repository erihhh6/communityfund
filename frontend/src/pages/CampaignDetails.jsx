import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Address from '../components/Address'
import CampaignImage from '../components/CampaignImage'
import MatchingPanel from '../components/MatchingPanel'
import MilestoneTimeline from '../components/MilestoneTimeline'
import ProgressBar from '../components/ProgressBar'
import StateBadge from '../components/StateBadge'
import TxAction from '../components/TxAction'
import UsdValue from '../components/UsdValue'
import VoteTally from '../components/VoteTally'
import { useCampaign } from '../hooks/useCampaign'
import { useCampaignMatching, useDonationMatching } from '../hooks/useCampaignMatching'
import { useCountdown } from '../hooks/useCountdown'
import { useEthPrice } from '../hooks/useEthPrice'
import { useNow } from '../hooks/useNow'
import { useTransaction } from '../hooks/useTransaction'
import { useWallet } from '../hooks/useWallet'
import {
  STATE,
  campaignPhase,
  currentMilestone,
  milestoneStatus,
  progressPercent,
  roundPhase,
  sameAddress,
  trancheAmount,
} from '../lib/contracts'
import {
  formatBps,
  formatDate,
  formatEth,
  formatTimeLeft,
  formatUsd,
  parseEth,
  resolveLink,
  weiToUsdCents,
} from '../lib/format'

const HISTORY_LABELS = {
  Contributed: 'Donație',
  MilestoneReleased: 'Tranșă plătită',
  MilestoneVoteRequested: 'Vot cerut',
  Voted: 'Vot',
  Refunded: 'Refund',
  MatchingReceived: 'Matching primit',
  MatchingReturned: 'Matching returnat',
}
const QUICK_AMOUNTS = ['0.01', '0.1', '0.5', '1']

function DonatePanel({ campaign, contract, account, matching, ethPrice, onDone }) {
  const [amount, setAmount] = useState('0.1')
  const value = parseEth(amount)
  const now = useNow()
  // Only while the round is open: after it ends, donations no longer count for matching.
  const roundOpen = Boolean(matching) && roundPhase(matching.round, now) === 'open'
  const extraMatching = useDonationMatching(matching, campaign.address, account, value, roundOpen)

  // Two ways to send ETH: a function call and a plain transfer to the contract's address.
  const donate = useTransaction(value ? { contract, method: 'contribute', value } : null, { onConfirmed: onDone })
  const transfer = useTransaction(value ? { to: campaign.address, value } : null, { onConfirmed: onDone })

  return (
    <section className="panel">
      <h2>Donează</h2>
      <label className="field">
        <span>Sumă (ETH)</span>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
        {amount && !value && <small className="field__error">Introdu o sumă mai mare decât 0.</small>}
        {value && ethPrice && (
          <small className="muted">≈ {formatUsd(weiToUsdCents(value, ethPrice), { approx: true })} la prețul curent</small>
        )}
        {value && roundOpen && extraMatching != null && (
          <small className="matching-hint" title="estimateMatching() − matchingOf(): matching-ul campaniei după donație, minus cel de acum">
            Donația ta ar adăuga ≈ {formatEth(extraMatching)} ETH matching din fondul rundei
          </small>
        )}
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

/**
 * Raised / goal. A goal set in USD is shown as entered, with the ETH goal it was converted to at creation
 * (the one the contract checks). USD values of ETH amounts use the current oracle price.
 */
function AmountRaised({ campaign, ethPrice }) {
  const raisedUsd = weiToUsdCents(campaign.raised, ethPrice)
  // Matching received from the round: part of the funds the tranches are computed from, not of the goal.
  const matchingLine = campaign.matching > 0n && (
    <p className="amount-matching">
      + {formatEth(campaign.matching)} ETH matching din rundă{' '}
      <span className="muted">· total {formatEth(campaign.totalFunds)} ETH</span>
    </p>
  )
  if (campaign.goalUsd > 0n) {
    return (
      <div>
        <p className="amount">
          <strong>{formatEth(campaign.raised)} ETH</strong>
          <span className="muted">
            {' '}
            strânși{raisedUsd != null && ` (≈ ${formatUsd(raisedUsd, { approx: true })})`}
          </span>
        </p>
        <p className="amount-usd">
          Țintă: <strong>{formatUsd(campaign.goalUsd)}</strong>{' '}
          <span className="muted">(≈ {formatEth(campaign.goal)} ETH, fixat la creare)</span>
        </p>
        {matchingLine}
      </div>
    )
  }
  return (
    <div>
      <p className="amount">
        <strong>{formatEth(campaign.raised)} ETH</strong>
        <span className="muted"> strânși din {formatEth(campaign.goal)} ETH</span>
      </p>
      {raisedUsd != null && (
        <p className="amount-usd muted">
          ≈ {formatUsd(raisedUsd, { approx: true })} din ≈{' '}
          {formatUsd(weiToUsdCents(campaign.goal, ethPrice), { approx: true })}, la prețul curent
        </p>
      )}
      {matchingLine}
    </div>
  )
}

function ProofLink({ uri }) {
  const href = resolveLink(uri)
  if (!href) return <span className="muted">{uri}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer">
      Vezi dovada ↗
    </a>
  )
}

// What the creator has to do next, while the campaign is in progress and no vote is open.
function pendingAction(campaign) {
  const n = campaign.claimedCount + 1
  if (campaign.claimedCount === 0) return 'retragă avansul'
  if (currentMilestone(campaign).voteEnd === 0) return `ceară votul pentru etapa ${n}`
  return `retragă tranșa etapei ${n}`
}

function closedText(campaign) {
  if (campaign.state === STATE.Completed) return 'Toate etapele au fost plătite. Campania s-a încheiat cu succes.'
  if (campaign.state === STATE.Failed) {
    return 'Termenul a expirat fără ca ținta să fie atinsă. Fiecare donator își poate recupera toată contribuția.'
  }
  const current = currentMilestone(campaign)
  const reason =
    current.voteEnd > 0 && current.noWeight > current.yesWeight
      ? `donatorii au respins etapa ${campaign.claimedCount + 1} la vot`
      : 'creatorul nu a acționat la timp'
  return `Campania a fost anulată: ${reason}. Fiecare donator își poate recupera partea din fondurile rămase.`
}

/** The next time limit (funding, vote, creator's action), counted down on the chain's clock. */
function DeadlineNotice({ campaign, onExpire }) {
  const remaining = useCountdown(campaign, campaign.nextDeadline, onExpire) ?? 0
  const phase = campaignPhase(campaign)
  const when = formatDate(campaign.nextDeadline)

  if (phase === 'funding') {
    return (
      <p className="deadline">
        Timp rămas: <strong>{formatTimeLeft(remaining)}</strong> <span className="muted">· până la {when}</span>
      </p>
    )
  }
  if (phase === 'voting') {
    return (
      <p className="deadline">
        Votul pentru etapa {campaign.claimedCount + 1} se încheie în <strong>{formatTimeLeft(remaining)}</strong>{' '}
        <span className="muted">· {when}</span>
      </p>
    )
  }
  if (phase === 'action') {
    return (
      <p className="deadline deadline--warning">
        Creatorul trebuie să {pendingAction(campaign)} până la <strong>{when}</strong> (mai sunt{' '}
        {formatTimeLeft(remaining)}). Altfel campania se anulează, iar donatorii își recuperează restul fondurilor.
      </p>
    )
  }
  return <p className="deadline deadline--closed">{closedText(campaign)}</p>
}

function HistoryDetails({ entry, account }) {
  const n = entry.milestone + 1
  const who = entry.account && (
    <>
      <Address value={entry.account} />
      {sameAddress(entry.account, account) && <span className="tag">tu</span>}
    </>
  )
  switch (entry.type) {
    case 'MilestoneReleased':
      return <span>Etapa {n} → creator</span>
    case 'MilestoneVoteRequested':
      return (
        <span>
          Etapa {n} · <ProofLink uri={entry.proofURI} />
        </span>
      )
    case 'Voted':
      return (
        <span>
          {who} · {entry.approve ? 'Da' : 'Nu'} la etapa {n}
        </span>
      )
    case 'MatchingReceived':
      return <span>Din runda de matching</span>
    case 'MatchingReturned':
      return <span>Partea nefolosită, înapoi în rundă</span>
    default:
      return <span>{who}</span>
  }
}

function HistoryAmount({ entry }) {
  if (entry.amount == null) return <span />
  if (entry.type === 'Voted') return <span className="history__amount muted">{formatEth(entry.amount)} ETH</span>
  return (
    <strong className="history__amount">
      {entry.type === 'Contributed' || entry.type === 'MatchingReceived' ? '+' : '−'}
      {formatEth(entry.amount)} ETH
    </strong>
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
        <p className="muted">Nicio activitate încă.</p>
      ) : (
        <ul className="history__list">
          {entries.map((entry) => (
            <li key={entry.id} className={`history__item history__item--${entry.type}`}>
              <span className="history__type">{HISTORY_LABELS[entry.type]}</span>
              <HistoryDetails entry={entry} account={account} />
              <HistoryAmount entry={entry} />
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
  const { campaign, contract, history, myContribution, myRefundable, myVote, myNftId, loading, error, refresh } =
    useCampaign(address)
  const [proofURI, setProofURI] = useState('')
  const { price: ethPrice } = useEthPrice()
  // The quadratic funding round, for campaigns created while one was open.
  const matching = useCampaignMatching(campaign)
  const refreshAll = () => Promise.all([refresh(), matching?.refresh()])

  const state = campaign?.state
  const phase = campaign ? campaignPhase(campaign) : null
  const current = campaign ? currentMilestone(campaign) : undefined
  // Milestones are numbered from 1 in the interface; the current one's index is `claimedCount`.
  const n = campaign ? campaign.claimedCount + 1 : 0

  const isCreator = Boolean(campaign) && sameAddress(account, campaign.creator)
  const goalReached = Boolean(campaign) && campaign.raised >= campaign.goal
  const canClaimAdvance =
    isCreator && campaign.claimedCount === 0 && goalReached && (state === STATE.Funding || state === STATE.InProgress)
  const canRequestVote = isCreator && state === STATE.InProgress && campaign.claimedCount >= 1 && current.voteEnd === 0
  const canClaimTranche =
    isCreator &&
    state === STATE.InProgress &&
    campaign.claimedCount >= 1 &&
    milestoneStatus(campaign, campaign.claimedCount) === 'approved'
  const isBacker = myContribution > 0n
  const canVote = phase === 'voting' && isBacker && !myVote
  const canRefund = (state === STATE.Failed || state === STATE.Cancelled) && myRefundable > 0n
  const proof = proofURI.trim()

  // At page level, so the status stays visible even after the button no longer applies.
  const claimAdvanceTx = useTransaction(canClaimAdvance ? { contract, method: 'claimMilestone' } : null, {
    onConfirmed: refresh,
  })
  const requestVoteTx = useTransaction(
    canRequestVote && proof ? { contract, method: 'requestMilestoneVote', args: [proof] } : null,
    {
      onConfirmed: () => {
        setProofURI('')
        return refresh()
      },
    },
  )
  const claimTrancheTx = useTransaction(canClaimTranche ? { contract, method: 'claimMilestone' } : null, {
    onConfirmed: refresh,
  })
  const voteYesTx = useTransaction(canVote ? { contract, method: 'vote', args: [true] } : null, { onConfirmed: refresh })
  const voteNoTx = useTransaction(canVote ? { contract, method: 'vote', args: [false] } : null, { onConfirmed: refresh })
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
  const isFunding = state === STATE.Funding
  const voteTxUsed = voteYesTx.status !== 'idle' || voteNoTx.status !== 'idle'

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
            {isFunding && goalReached && <span className="tag tag--success">Ținta atinsă</span>}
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
              <dt>Termen finanțare</dt>
              <dd>{formatDate(campaign.deadline)}</dd>
            </div>
            <div>
              <dt>Eliberat creatorului</dt>
              <dd>
                {formatEth(campaign.released)} din {formatEth(campaign.totalFunds)} ETH
              </dd>
            </div>
          </dl>

          <MilestoneTimeline campaign={campaign} ethPrice={ethPrice} />
          <History entries={history} account={account} />
        </article>

        <aside className="details__side">
          <section className="panel">
            <AmountRaised campaign={campaign} ethPrice={ethPrice} />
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
                  {campaign.claimedCount}/{campaign.milestoneCount}
                </strong>
                <span className="muted">etape plătite</span>
              </div>
            </div>
            <DeadlineNotice campaign={campaign} onExpire={() => refresh().catch(() => {})} />
          </section>

          {campaign.round && (
            <MatchingPanel
              campaign={campaign}
              contract={contract}
              matching={matching}
              ethPrice={ethPrice}
              onChanged={() => refreshAll().catch(() => {})}
            />
          )}

          {!account ? (
            <p className="hint">Conectează portofelul ca să donezi, să votezi sau să-ți vezi contribuția.</p>
          ) : (
            <section className="panel">
              <h2>Contul tău</h2>
              <dl className="facts facts--compact">
                <div>
                  <dt>Contribuția mea</dt>
                  <dd>
                    {formatEth(myContribution)} ETH{' '}
                    {myContribution > 0n && <UsdValue wei={myContribution} price={ethPrice} />}
                  </dd>
                </div>
                <div>
                  <dt>NFT Supporter</dt>
                  <dd>{myNftId != null ? `Da, #${myNftId}` : 'Nu (îl primești la prima donație)'}</dd>
                </div>
              </dl>
            </section>
          )}

          {account && !wrongNetwork && isFunding && (
            <DonatePanel
              campaign={campaign}
              contract={contract}
              account={account}
              matching={matching}
              ethPrice={ethPrice}
              onDone={refreshAll}
            />
          )}

          {account && phase === 'voting' && (isBacker || voteTxUsed) && (
            <section className="panel panel--highlight">
              <h2>
                Vot: etapa {n}, „{current.title}”
              </h2>
              {current.proofURI && (
                <p>
                  Dovada creatorului: <ProofLink uri={current.proofURI} />
                </p>
              )}
              <VoteTally milestone={current} />
              {myVote ? (
                <p>
                  {myVote.approve == null
                    ? 'Ai votat deja pentru această etapă.'
                    : `Ai votat „${myVote.approve ? 'Da' : 'Nu'}” pentru această etapă, cu greutatea de ${formatEth(myVote.weight)} ETH.`}
                </p>
              ) : (
                <p>
                  Votul tău cântărește <strong>{formatEth(myContribution)} ETH</strong>, cât ai donat. Etapa e respinsă
                  doar dacă „Nu” cântărește mai mult decât „Da”.
                </p>
              )}
              {(canVote || voteYesTx.status !== 'idle') && <TxAction tx={voteYesTx} label="Aprob" />}
              {(canVote || voteNoTx.status !== 'idle') && <TxAction tx={voteNoTx} label="Resping" variant="secondary" />}
            </section>
          )}
          {account && phase === 'voting' && !isBacker && !isCreator && (
            <p className="hint">Doar donatorii campaniei votează etapele.</p>
          )}

          {(canClaimAdvance || claimAdvanceTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Retrage avansul</h2>
              <p>
                {canClaimAdvance
                  ? `Ținta a fost atinsă. Poți retrage avansul (etapa 1, ${formatBps(campaign.milestones[0].bps)}%): ~${formatEth(trancheAmount(campaign, 0))} ETH.${isFunding ? ' Retragerea închide donațiile.' : ''}`
                  : 'Avansul a fost transferat în portofelul tău.'}
              </p>
              <TxAction tx={claimAdvanceTx} label="Retrage avansul" />
            </section>
          )}

          {(canRequestVote || requestVoteTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Cere votul pentru etapa {n}</h2>
              {canRequestVote ? (
                <>
                  <p>
                    Publică dovada că etapa „{current.title}” a fost realizată (de exemplu o poză sau un document urcat
                    pe IPFS). Donatorii votează apoi dacă se eliberează tranșa de ~
                    {formatEth(trancheAmount(campaign, campaign.claimedCount))} ETH.
                  </p>
                  <label className="field">
                    <span>Link către dovadă</span>
                    <input
                      value={proofURI}
                      onChange={(event) => setProofURI(event.target.value)}
                      placeholder="ipfs://<CID>"
                    />
                  </label>
                </>
              ) : (
                <p>Votul a fost deschis.</p>
              )}
              <TxAction tx={requestVoteTx} label="Cere votul" />
            </section>
          )}

          {(canClaimTranche || claimTrancheTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Retrage tranșa</h2>
              <p>
                {canClaimTranche
                  ? `Votul s-a încheiat și etapa ${n} („${current.title}”) a fost aprobată. Poți retrage ~${formatEth(trancheAmount(campaign, campaign.claimedCount))} ETH.`
                  : 'Tranșa a fost transferată în portofelul tău.'}
              </p>
              <TxAction tx={claimTrancheTx} label={canClaimTranche ? `Retrage tranșa etapei ${n}` : 'Retrage tranșa'} />
            </section>
          )}

          {(canRefund || refundTx.status !== 'idle') && (
            <section className="panel panel--highlight">
              <h2>Recuperează banii</h2>
              <p>
                {!canRefund
                  ? 'Banii au fost returnați în portofelul tău.'
                  : state === STATE.Failed
                    ? `Campania s-a încheiat fără să atingă ținta. Îți recuperezi toată contribuția: ${formatEth(myRefundable)} ETH.`
                    : `Campania a fost anulată. Primești partea ta din fondurile rămase (contribuția × rămas / total): ${formatEth(myRefundable)} ETH.`}
              </p>
              <TxAction tx={refundTx} label={canRefund ? `Recuperează ${formatEth(myRefundable)} ETH` : 'Recuperează'} />
            </section>
          )}

          {isCreator && isFunding && !goalReached && (
            <p className="hint">Ești creatorul campaniei. Poți retrage avansul (etapa 1) după ce ținta e atinsă.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
