import { Link } from 'react-router-dom'
import { useCountdown } from '../hooks/useCountdown'
import { useWallet } from '../hooks/useWallet'
import { STATE, campaignPhase, progressPercent, sameAddress, trancheParts } from '../lib/contracts'
import { formatEth, formatTimeLeft, formatUsd, pluralRo, weiToUsdCents } from '../lib/format'
import CampaignImage from './CampaignImage'
import ProgressBar from './ProgressBar'
import StateBadge from './StateBadge'
import TrancheBar from './TrancheBar'

// Where the campaign is in its milestones; null while funding.
function milestoneProgress(campaign) {
  const { state, claimedCount, milestoneCount } = campaign
  if (state === STATE.InProgress) return `Etapa ${claimedCount + 1} din ${milestoneCount}`
  if (state === STATE.Completed || state === STATE.Cancelled) return `Etape plătite: ${claimedCount} din ${milestoneCount}`
  if (state === STATE.Failed) return 'Ținta nu a fost atinsă'
  return null
}

// Goal set in USD: shown as entered. Otherwise, the amounts at the current price (if there is one).
function UsdLine({ campaign, ethPrice }) {
  const raisedUsd = weiToUsdCents(campaign.raised, ethPrice)
  if (campaign.goalUsd > 0n) {
    return (
      <p className="card__usd muted">
        Țintă: {formatUsd(campaign.goalUsd)}
        {raisedUsd != null && <> · strânși ≈ {formatUsd(raisedUsd, { approx: true })}</>}
      </p>
    )
  }
  if (raisedUsd == null) return null
  return (
    <p className="card__usd muted">
      ≈ {formatUsd(raisedUsd, { approx: true })} / {formatUsd(weiToUsdCents(campaign.goal, ethPrice), { approx: true })}
    </p>
  )
}

// Matching from the quadratic funding round: received, or the current estimate (`matchingOf`).
// Failed and cancelled campaigns cannot claim it, so no estimate is shown for them.
function MatchingLine({ campaign, estimate }) {
  if (!campaign.round) return null
  if (campaign.matching > 0n) {
    return <p className="card__matching">+ {formatEth(campaign.matching)} ETH matching</p>
  }
  if (!estimate || campaign.state === STATE.Failed || campaign.state === STATE.Cancelled) return null
  return (
    <p className="card__matching" title="Estimare: partea campaniei din fondul rundei de matching, la scorurile de acum">
      +≈ {formatEth(estimate)} ETH matching
    </p>
  )
}

/**
 * `ethPrice` comes from the page (one useEthPrice for all the cards); null hides the USD values.
 * `matchingEstimate` too (one read of the round for all the cards): the campaign's `matchingOf`, in wei.
 */
export default function CampaignCard({ campaign, ethPrice, matchingEstimate, onExpire }) {
  const { account } = useWallet()
  const percent = progressPercent(campaign)
  const phase = campaignPhase(campaign)
  // Counts down to the next deadline even when it is not shown, so the card is re-read when the state changes.
  const remaining = useCountdown(campaign, campaign.nextDeadline, onExpire)

  return (
    <Link to={`/campaign/${campaign.address}`} className="card">
      <div className="card__media">
        <CampaignImage uri={campaign.imageURI} title={campaign.title} className="card__image" />
        <div className="card__tags">
          <StateBadge state={campaign.state} />
          {sameAddress(campaign.creator, account) && <span className="tag">Campania ta</span>}
        </div>
      </div>
      <div className="card__body">
        <h3 className="card__title">{campaign.title}</h3>
        {/* Until the goal is reached, what counts is the way to it; after that, where the money is. */}
        {campaign.claimedCount > 0 || campaign.state === STATE.InProgress ? (
          <TrancheBar thin tranches={trancheParts(campaign)} label={milestoneProgress(campaign)} />
        ) : (
          <ProgressBar percent={percent} />
        )}
        <div className="card__stats">
          <span>
            <strong>{formatEth(campaign.raised)} ETH</strong> <span className="muted">din {formatEth(campaign.goal)}</span>
          </span>
          <span className="card__percent">{percent}%</span>
        </div>
        <UsdLine campaign={campaign} ethPrice={ethPrice} />
        <MatchingLine campaign={campaign} estimate={matchingEstimate} />
        <div className="card__meta muted">
          <span>
            {phase === 'funding' ? `Timp rămas: ${formatTimeLeft(remaining)}` : milestoneProgress(campaign)}
            {phase === 'voting' && ` · vot: ${formatTimeLeft(remaining)}`}
          </span>
          <span>{pluralRo(campaign.backersCount, 'donator', 'donatori')}</span>
        </div>
      </div>
    </Link>
  )
}
