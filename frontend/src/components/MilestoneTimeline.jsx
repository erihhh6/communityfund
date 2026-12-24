import { STATE, milestoneStatus, trancheAmount, trancheParts } from '../lib/contracts'
import { formatBps, formatEth, resolveLink } from '../lib/format'
import Countdown from './Countdown'
import TrancheBar from './TrancheBar'
import UsdValue from './UsdValue'
import VoteTally from './VoteTally'

// Failed or cancelled: the remaining tranches will never be paid.
const isClosed = (campaign) => campaign.state === STATE.Failed || campaign.state === STATE.Cancelled

function StatusLabel({ campaign, milestone, status }) {
  switch (status) {
    case 'paid':
      return 'Plătită'
    case 'voting':
      return (
        <>
          Vot deschis · <Countdown campaign={campaign} until={milestone.voteEnd} />
        </>
      )
    case 'approved':
      return campaign.state === STATE.InProgress ? 'Aprobată — creatorul poate retrage tranșa' : 'Aprobată'
    case 'rejected':
      return 'Respinsă'
    default:
      return isClosed(campaign) ? 'Neplătită' : 'În așteptare'
  }
}

function Proof({ uri }) {
  const href = resolveLink(uri)
  if (!href) return <span className="muted">Dovadă: {uri}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer">
      Vezi dovada ↗
    </a>
  )
}

const PART_TEXTS = { paid: '✓ ', voting: 'vot · ', approved: 'aprobat · ', rejected: 'respins · ' }

/** Where the money is now: what the creator received, what is still in the contract, and for which milestone. */
function MoneySplit({ campaign, ethPrice }) {
  const held = campaign.totalFunds - campaign.released
  // Once closed, backers take their part out of the contract, so only "not paid" stays true.
  const heldLabel = isClosed(campaign) ? 'neplătiți creatorului' : 'păstrați în contract'
  const tranches = trancheParts(campaign).map((part) => ({
    ...part,
    text: `${PART_TEXTS[part.status] ?? ''}${formatBps(part.bps)}%`,
  }))

  return (
    <div className="money">
      <dl className="money__amounts">
        <div className="money__paid">
          <dt>plătiți creatorului</dt>
          <dd>
            {formatEth(campaign.released)} ETH <UsdValue wei={campaign.released} price={ethPrice} />
          </dd>
        </div>
        <div className="money__held">
          <dt>{heldLabel}</dt>
          <dd>
            {formatEth(held)} ETH <UsdValue wei={held} price={ethPrice} />
          </dd>
        </div>
      </dl>
      <TrancheBar
        tranches={tranches}
        label={`${campaign.claimedCount} din ${campaign.milestoneCount} etape plătite, ${formatEth(held)} ETH ${heldLabel}`}
      />
    </div>
  )
}

/** The campaign's milestones: share, tranche, proof, vote and status of each. `ethPrice`: for the USD values. */
export default function MilestoneTimeline({ campaign, ethPrice }) {
  return (
    <section className="milestones">
      <h2>Unde sunt banii</h2>
      <MoneySplit campaign={campaign} ethPrice={ethPrice} />
      <ol className="milestones__list">
        {campaign.milestones.map((milestone, i) => {
          const status = milestoneStatus(campaign, i)
          const amount = trancheAmount(campaign, i)
          return (
            <li key={i} className={`milestone milestone--${status}`}>
              <span className="milestone__number">{status === 'paid' ? '✓' : i + 1}</span>
              <div className="milestone__body">
                <div className="milestone__head">
                  <strong>{milestone.title}</strong>
                  <span className="muted">{formatBps(milestone.bps)}%</span>
                  <span className="milestone__status">
                    <StatusLabel campaign={campaign} milestone={milestone} status={status} />
                  </span>
                </div>
                <p className="milestone__amount">
                  {status === 'paid' && <>Tranșă plătită: {formatEth(amount)} ETH</>}
                  {status !== 'paid' && (isClosed(campaign) ? 'Tranșa nu se mai plătește.' : <>Tranșă estimată: ~{formatEth(amount)} ETH</>)}
                  {(status === 'paid' || !isClosed(campaign)) && (
                    <UsdValue wei={amount} price={ethPrice} prefix=" (≈ " suffix=")" />
                  )}
                  {i === 0 && <span className="muted"> · avans, fără vot, după atingerea țintei</span>}
                </p>
                {milestone.proofURI && <Proof uri={milestone.proofURI} />}
                {milestone.voteEnd > 0 && <VoteTally milestone={milestone} />}
              </div>
            </li>
          )
        })}
      </ol>
      <p className="muted milestones__rule">
        Votul e ponderat cu suma donată. O etapă e respinsă doar dacă „Nu” cântărește mai mult decât „Da”; fără voturi
        sau la egalitate, e aprobată.
      </p>
    </section>
  )
}
