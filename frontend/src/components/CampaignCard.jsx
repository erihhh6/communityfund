import { Link } from 'react-router-dom'
import { useWallet } from '../hooks/useWallet'
import { progressPercent, sameAddress } from '../lib/contracts'
import { formatEth, pluralRo } from '../lib/format'
import CampaignImage from './CampaignImage'
import Countdown from './Countdown'
import ProgressBar from './ProgressBar'
import StateBadge from './StateBadge'

export default function CampaignCard({ campaign, onExpire }) {
  const { account } = useWallet()
  const percent = progressPercent(campaign)

  return (
    <Link to={`/campaign/${campaign.address}`} className="card">
      <CampaignImage uri={campaign.imageURI} title={campaign.title} className="card__image" />
      <div className="card__body">
        <div className="card__tags">
          <StateBadge state={campaign.state} />
          {sameAddress(campaign.creator, account) && <span className="tag">Campania ta</span>}
        </div>
        <h3 className="card__title">{campaign.title}</h3>
        <ProgressBar percent={percent} />
        <div className="card__stats">
          <span>
            <strong>{formatEth(campaign.raised)}</strong> / {formatEth(campaign.goal)} ETH
          </span>
          <span className="muted">{percent}%</span>
        </div>
        <div className="card__meta muted">
          <span>
            ⏱ <Countdown campaign={campaign} onExpire={onExpire} />
          </span>
          <span>{pluralRo(campaign.backersCount, 'donator', 'donatori')}</span>
        </div>
      </div>
    </Link>
  )
}
