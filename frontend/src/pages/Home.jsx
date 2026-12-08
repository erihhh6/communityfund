import { useState } from 'react'
import { Link } from 'react-router-dom'
import CampaignCard from '../components/CampaignCard'
import { useCampaigns } from '../hooks/useCampaigns'
import { useEthPrice } from '../hooks/useEthPrice'
import { useMatchingEstimates } from '../hooks/useMatchingEstimates'
import { STATE } from '../lib/contracts'

const TABS = [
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
  const visible = inTab(current)

  return (
    <>
      <section className="hero">
        <div>
          <h1>Campanii</h1>
          <p className="muted">
            Susține proiecte comunitare cu ETH. Banii rămân în contract și se eliberează pe etape, după votul
            donatorilor. La prima donație primești un NFT Supporter. Dacă ținta nu e atinsă sau proiectul e oprit,
            îți recuperezi banii. Campaniile din <Link to="/round">runda de matching</Link> primesc în plus o parte
            dintr-un fond comun, mai mare când au mulți donatori.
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
    </>
  )
}
