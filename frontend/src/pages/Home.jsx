import { useState } from 'react'
import { Link } from 'react-router-dom'
import CampaignCard from '../components/CampaignCard'
import HeroScene from '../components/HeroScene'
import HowItWorks from '../components/HowItWorks'
import { useCampaigns } from '../hooks/useCampaigns'
import { useEthPrice } from '../hooks/useEthPrice'
import { useMatchingEstimates } from '../hooks/useMatchingEstimates'
import { STATE } from '../lib/contracts'
import { formatEth } from '../lib/format'

const TABS = [
  { id: 'all', states: Object.values(STATE), label: 'Toate', empty: 'Nicio campanie încă. Creează tu prima.' },
  { id: 'funding', states: [STATE.Funding], label: 'În finanțare', empty: 'Nicio campanie în finanțare acum.' },
  { id: 'progress', states: [STATE.InProgress], label: 'În derulare', empty: 'Nicio campanie în derulare.' },
  { id: 'completed', states: [STATE.Completed], label: 'Finalizate', empty: 'Nicio campanie finalizată încă.' },
  {
    id: 'closed',
    states: [STATE.Failed, STATE.Cancelled],
    label: 'Eșuate și anulate',
    empty: 'Nicio campanie eșuată sau anulată.',
  },
]

export default function Home() {
  const { campaigns, loading, error, reload } = useCampaigns()
  // Read once for all the cards.
  const { price: ethPrice } = useEthPrice()
  const matchingEstimates = useMatchingEstimates(campaigns)
  const [tab, setTab] = useState(TABS[0].id)

  const inTab = (t) => campaigns.filter((c) => t.states.includes(c.state))
  const current = TABS.find((t) => t.id === tab)
  // Open campaigns first (the order of `enum State`); within a state, newest first, as they come.
  const visible = inTab(current).sort((a, b) => a.state - b.state)
  const sum = (field) => campaigns.reduce((total, c) => total + c[field], 0n)

  return (
    <>
      <section className="hero">
        <div>
          <h1>Proiecte din comunitate, plătite pe etape</h1>
          <p>
            Donezi în ETH. Creatorul primește un avans când ținta e atinsă, iar restul banilor rămâne în contract până
            trece votul donatorilor pentru fiecare etapă.
          </p>
          <div className="hero__actions">
            <Link to="/create" className="btn btn--primary btn--large">
              Creează campanie
            </Link>
            <Link to="/round" className="btn btn--secondary btn--large">
              Vezi runda de matching
            </Link>
          </div>
          {campaigns.length > 0 && (
            <dl className="hero__stats">
              <div>
                <dt>{campaigns.length === 1 ? 'campanie' : 'campanii'}</dt>
                <dd>{campaigns.length}</dd>
              </div>
              <div>
                <dt>ETH donați</dt>
                <dd>{formatEth(sum('raised'), 2)}</dd>
              </div>
              <div>
                <dt>ETH plătiți pe etape</dt>
                <dd>{formatEth(sum('released'), 2)}</dd>
              </div>
            </dl>
          )}
        </div>
        <HeroScene />
      </section>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tabs__tab${tab === t.id ? ' tabs__tab--active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              <span className="tabs__count">{inTab(t).length}</span>
            </button>
          ))}
        </div>
        <span className="live" title="Lista se actualizează singură din events">
          live
        </span>
      </div>

      {error && <p className="banner banner--error banner--inline">{error}</p>}
      {loading && <p className="muted">Se încarcă campaniile…</p>}
      {!loading && !error && visible.length === 0 && <p className="empty">{current.empty}</p>}
      {visible.length > 0 && (
        <div className="grid">
          {visible.map((campaign) => (
            <CampaignCard
              key={campaign.address}
              campaign={campaign}
              ethPrice={ethPrice}
              matchingEstimate={matchingEstimates.get(campaign.address.toLowerCase())}
              onExpire={() => reload(campaign.address).catch(() => {})}
            />
          ))}
        </div>
      )}

      <HowItWorks />
    </>
  )
}
