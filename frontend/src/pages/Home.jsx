import { useState } from 'react'
import { Link } from 'react-router-dom'
import CampaignCard from '../components/CampaignCard'
import { useCampaigns } from '../hooks/useCampaigns'
import { STATE } from '../lib/contracts'

const TABS = [
  { state: STATE.Active, label: 'Active', empty: 'Nicio campanie activă acum.' },
  { state: STATE.Successful, label: 'Reușite', empty: 'Nicio campanie nu și-a atins încă ținta.' },
  { state: STATE.Failed, label: 'Eșuate', empty: 'Nicio campanie eșuată.' },
]

export default function Home() {
  const { campaigns, loading, error, reload } = useCampaigns()
  const [tab, setTab] = useState(STATE.Active)

  const current = TABS.find((t) => t.state === tab)
  const visible = campaigns.filter((c) => c.state === tab)

  return (
    <>
      <section className="hero">
        <div>
          <h1>Campanii</h1>
          <p className="muted">
            Susține proiecte cu ETH. La prima donație primești un NFT Supporter. Dacă ținta nu e atinsă la termen,
            îți recuperezi banii.
          </p>
        </div>
        <Link to="/create" className="btn btn--primary">
          Creează campanie
        </Link>
      </section>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.state}
              type="button"
              role="tab"
              aria-selected={tab === t.state}
              className={`tabs__tab${tab === t.state ? ' tabs__tab--active' : ''}`}
              onClick={() => setTab(t.state)}
            >
              {t.label}
              <span className="tabs__count">{campaigns.filter((c) => c.state === t.state).length}</span>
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
              onExpire={() => reload(campaign.address).catch(() => {})}
            />
          ))}
        </div>
      )}
    </>
  )
}
