import { Link } from 'react-router-dom'
import { useNow } from '../hooks/useNow'
import { useTransaction } from '../hooks/useTransaction'
import {
  STATE,
  canClaimMatching,
  matchingStatus,
  matchingToReturn,
  poolSharePercent,
  roundDeadline,
  roundPhase,
} from '../lib/contracts'
import { formatDate, formatEth, formatPercent } from '../lib/format'
import Countdown from './Countdown'
import TxAction from './TxAction'
import UsdValue from './UsdValue'

// What happened to the campaign's matching once the round has ended.
function outcomeText(campaign, project, phase, round) {
  const amount = `${formatEth(project.matching)} ETH`
  switch (matchingStatus(campaign, project, phase)) {
    case 'claimed': {
      const received = `Campania a primit ${formatEth(campaign.matching)} ETH matching din rundă.`
      const active = campaign.state === STATE.Funding || campaign.state === STATE.InProgress
      return active ? `${received} Se eliberează pe etape, împreună cu donațiile.` : received
    }
    case 'eligible':
      return project.matching > 0n
        ? `Runda s-a încheiat. Matching-ul campaniei: ${amount}. Oricine îl poate trimite în contractul campaniei, până la ${formatDate(round.claimDeadline)}.`
        : 'Runda s-a încheiat, dar campania nu a primit donații în timpul rundei, deci nu are matching.'
    case 'funding':
      return `Matching-ul final al campaniei: ${amount}. Se poate revendica doar dacă ținta e atinsă până la ${formatDate(round.claimDeadline)}.`
    default:
      if (campaign.state === STATE.Failed) return `Campania a eșuat, deci partea ei din fond (${amount}) rămâne în rundă.`
      if (campaign.state === STATE.Cancelled) return `Campania a fost anulată înainte să primească matching-ul (${amount}), deci partea ei rămâne în rundă.`
      return `Perioada de revendicare s-a încheiat fără ca matching-ul (${amount}) să fie revendicat.`
  }
}

/**
 * The campaign's part in its quadratic funding round: the live estimate while the round is open, then the
 * claim (anyone can send it) or the amount received, and, after a cancellation, returning the unused matching.
 * `contract` is the campaign's contract; `matching` comes from useCampaignMatching.
 */
export default function MatchingPanel({ campaign, contract, matching, ethPrice, onChanged }) {
  const now = useNow()
  const phase = matching ? roundPhase(matching.round, now) : null

  const claimable = Boolean(matching) && canClaimMatching(campaign, matching.project, phase)
  const toReturn = matchingToReturn(campaign)
  const canReturn =
    Boolean(matching) && campaign.state === STATE.Cancelled && campaign.matching > 0n && !matching.returned

  const claimTx = useTransaction(
    claimable ? { contract: matching.contract, method: 'claimMatching', args: [campaign.address] } : null,
    { onConfirmed: onChanged },
  )
  const returnTx = useTransaction(canReturn ? { contract, method: 'returnMatching' } : null, {
    onConfirmed: onChanged,
  })

  if (!matching) {
    return (
      <section className="panel">
        <h2>Runda de matching</h2>
        <p className="muted">Se încarcă runda de matching…</p>
      </section>
    )
  }

  const { round, project } = matching
  const share = poolSharePercent(project.score, round.totalScore)

  return (
    <section className={`panel${claimable || canReturn ? ' panel--highlight' : ''}`}>
      <h2>Runda de matching</h2>
      {phase === 'open' ? (
        <>
          <p>
            Campania participă la runda de matching. Donațiile primite până la finalul rundei îi aduc o parte din fondul
            de <strong>{formatEth(round.pool)} ETH</strong>, după formula quadratică: contează mai mult numărul
            donatorilor decât suma.
          </p>
          <dl className="facts facts--compact">
            <div>
              <dt>Matching estimat acum</dt>
              <dd>
                ≈ {formatEth(project.matching)} ETH <UsdValue wei={project.matching} price={ethPrice} />
              </dd>
            </div>
            <div>
              <dt>Cota din fond</dt>
              <dd>{formatPercent(share)}</dd>
            </div>
            <div>
              <dt>Runda se încheie în</dt>
              <dd>
                <Countdown campaign={round} until={roundDeadline(round, phase)} onExpire={onChanged} />
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <p>{outcomeText(campaign, project, phase, round)}</p>
      )}

      {(claimable || claimTx.status !== 'idle') && (
        <TxAction
          tx={claimTx}
          label={`Revendică matching-ul (${formatEth(project.matching)} ETH)`}
          description="Apelează claimMatching() pe contractul rundei. Banii ajung în campanie, nu la cel care trimite tranzacția."
        />
      )}

      {canReturn && (
        <p>
          Campania a fost anulată. Partea nefolosită din matching (≈ {formatEth(toReturn)} ETH) se întoarce în rundă,
          nu la donatori. Oricine poate trimite tranzacția.
        </p>
      )}
      {campaign.state === STATE.Cancelled && matching.returned && returnTx.status === 'idle' && (
        <p className="muted">Partea nefolosită din matching a fost returnată în rundă.</p>
      )}
      {(canReturn || returnTx.status !== 'idle') && (
        <TxAction
          tx={returnTx}
          label="Returnează matching-ul în rundă"
          variant="secondary"
          description="Apelează returnMatching() pe contractul campaniei."
        />
      )}

      <Link to="/round">Vezi runda de matching →</Link>
    </section>
  )
}
