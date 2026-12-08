import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CampaignImage from '../components/CampaignImage'
import TxAction from '../components/TxAction'
import { useContracts } from '../hooks/useContracts'
import { useTransaction } from '../hooks/useTransaction'
import { useWallet } from '../hooks/useWallet'
import { factoryInterface } from '../lib/contracts'
import { formatEth, formatTimeLeft, parseEth } from '../lib/format'

const UNITS = {
  minutes: { label: 'minute', seconds: 60 },
  hours: { label: 'ore', seconds: 3600 },
  days: { label: 'zile', seconds: 86400 },
}

// Same limits as MIN_DURATION / MAX_DURATION in CampaignFactory.sol
const MIN_DURATION = 60
const MAX_DURATION = 90 * 86400

function validate(form) {
  const errors = {}
  if (!form.title.trim()) errors.title = 'Titlul e obligatoriu.'

  const goal = parseEth(form.goal)
  if (!goal) errors.goal = 'Ținta trebuie să fie o sumă mai mare decât 0.'

  const duration = Math.round(Number(form.duration.replace(',', '.')) * UNITS[form.unit].seconds)
  if (!Number.isFinite(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
    errors.duration = 'Durata trebuie să fie între 1 minut și 90 de zile.'
  }
  return { errors, goal, duration }
}

// The new campaign's address comes from the CampaignCreated event in the receipt.
function createdCampaignAddress(receipt) {
  for (const log of receipt.logs) {
    const parsed = factoryInterface.parseLog(log)
    if (parsed?.name === 'CampaignCreated') return parsed.args.campaign
  }
  return null
}

export default function CreateCampaign() {
  const navigate = useNavigate()
  const { account } = useWallet()
  const { factory } = useContracts()

  const [form, setForm] = useState({ title: '', description: '', imageURI: '', goal: '1', duration: '7', unit: 'days' })
  const [touched, setTouched] = useState({})

  const { errors, goal, duration } = validate(form)
  const valid = Object.keys(errors).length === 0

  const tx = useTransaction(
    factory && valid
      ? {
          contract: factory,
          method: 'createCampaign',
          args: [form.title.trim(), form.description.trim(), form.imageURI.trim(), goal, BigInt(duration)],
        }
      : null,
    {
      onConfirmed: (receipt) => {
        const address = createdCampaignAddress(receipt)
        if (address) navigate(`/campaign/${address}`)
      },
    },
  )

  const update = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }))
  const touch = (field) => () => setTouched((t) => ({ ...t, [field]: true }))
  // Errors appear once the user has typed in the field or left it.
  const showError = (field) => (touched[field] || form[field] !== '') && errors[field]

  return (
    <div className="create">
      <h1>Creează o campanie</h1>

      <div className="create__grid">
        <form className="panel form" onSubmit={(event) => event.preventDefault()}>
          <label className="field">
            <span>Titlu</span>
            <input
              value={form.title}
              onChange={update('title')}
              onBlur={touch('title')}
              maxLength={100}
              placeholder="ex. Bibliotecă pentru școala din sat"
            />
            {showError('title') && <small className="field__error">{errors.title}</small>}
          </label>

          <label className="field">
            <span>Descriere</span>
            <textarea value={form.description} onChange={update('description')} rows={4} placeholder="Ce vrei să realizezi cu banii strânși?" />
          </label>

          <label className="field">
            <span>Imagine (URL sau ipfs://)</span>
            <input value={form.imageURI} onChange={update('imageURI')} placeholder="ipfs://<CID> sau https://…" />
            <small className="muted">Imaginile pe IPFS (ex. urcate pe Pinata) se afișează printr-un gateway public.</small>
          </label>

          <div className="field-row">
            <label className="field">
              <span>Țintă (ETH)</span>
              <input value={form.goal} onChange={update('goal')} onBlur={touch('goal')} inputMode="decimal" />
              {showError('goal') && <small className="field__error">{errors.goal}</small>}
            </label>

            <label className="field">
              <span>Durată</span>
              <div className="input-group">
                <input value={form.duration} onChange={update('duration')} onBlur={touch('duration')} inputMode="decimal" />
                <select value={form.unit} onChange={update('unit')}>
                  {Object.entries(UNITS).map(([key, unit]) => (
                    <option key={key} value={key}>
                      {unit.label}
                    </option>
                  ))}
                </select>
              </div>
              {showError('duration') && <small className="field__error">{errors.duration}</small>}
            </label>
          </div>

          {!account ? (
            <p className="hint">Conectează portofelul ca să creezi o campanie.</p>
          ) : !valid ? (
            <p className="hint">Completează formularul ca să vezi estimarea gas-ului.</p>
          ) : null}
          <TxAction tx={tx} label="Lansează campania" />
        </form>

        <aside className="create__preview">
          <p className="muted">Previzualizare</p>
          <div className="card card--static">
            <CampaignImage uri={form.imageURI.trim()} title={form.title} className="card__image" />
            <div className="card__body">
              <h3 className="card__title">{form.title.trim() || 'Titlul campaniei'}</h3>
              <p className="muted">{form.description.trim() || 'Descrierea apare aici.'}</p>
              <div className="card__stats">
                <span>
                  Țintă: <strong>{goal ? formatEth(goal) : '—'} ETH</strong>
                </span>
                <span className="muted">{errors.duration ? '—' : formatTimeLeft(duration)}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
