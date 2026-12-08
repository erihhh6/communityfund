import { formatEther } from 'ethers'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CampaignImage from '../components/CampaignImage'
import MilestoneEditor from '../components/MilestoneEditor'
import TxAction from '../components/TxAction'
import UsdValue from '../components/UsdValue'
import { useContracts } from '../hooks/useContracts'
import { useEthPrice } from '../hooks/useEthPrice'
import { useTransaction } from '../hooks/useTransaction'
import { useWallet } from '../hooks/useWallet'
import { factoryInterface } from '../lib/contracts'
import {
  formatBps,
  formatEth,
  formatTimeLeft,
  formatUsd,
  parseEth,
  parseUsd,
  usdCentsToWei,
  weiToUsdCents,
} from '../lib/format'
import { newMilestoneRow, validateMilestones } from '../lib/milestones'

const UNITS = {
  minutes: { label: 'minute', seconds: 60 },
  hours: { label: 'ore', seconds: 3600 },
  days: { label: 'zile', seconds: 86400 },
}

// Same limits as MIN_DURATION / MAX_DURATION in CampaignFactory.sol
const MIN_DURATION = 60
const MAX_DURATION = 90 * 86400

/**
 * `goal` is always in wei: what the contract will check. With a USD goal it is a preview at the current
 * price (computed like CrowdfundMath.usdToWei); the contract converts again, at the price in the block.
 * `goalUsd`: the USD goal, in cents, sent to createCampaignUsd; null for a goal in ETH.
 */
function validate(form, ethPrice) {
  const errors = {}
  if (!form.title.trim()) errors.title = 'Titlul e obligatoriu.'

  let goal = null
  let goalUsd = null
  if (form.currency === 'USD') {
    goalUsd = parseUsd(form.goal)
    if (!goalUsd) errors.goal = 'Ținta trebuie să fie o sumă în USD mai mare decât 0, cu cel mult 2 zecimale.'
    else if (!ethPrice) errors.goal = 'Fără un preț ETH/USD valid, ținta se poate da doar în ETH.'
    else goal = usdCentsToWei(goalUsd, ethPrice)
  } else {
    goal = parseEth(form.goal)
    if (!goal) errors.goal = 'Ținta trebuie să fie o sumă mai mare decât 0.'
  }

  const duration = Math.round(Number(form.duration.replace(',', '.')) * UNITS[form.unit].seconds)
  if (!Number.isFinite(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
    errors.duration = 'Durata trebuie să fie între 1 minut și 90 de zile.'
  }

  const milestones = validateMilestones(form.milestones)
  if (milestones.error) errors.milestones = milestones.error
  return { errors, goal, goalUsd, duration, milestones }
}

// When switching between ETH and USD, the amount typed so far is converted at the current price
// (rounded: whole dollars, at most 4 ETH decimals). An amount that is not valid stays as it is.
function convertGoal(text, to, ethPrice) {
  if (!ethPrice) return text
  let converted = null
  if (to === 'USD') {
    const cents = weiToUsdCents(parseEth(text), ethPrice)
    converted = cents == null ? null : ((cents + 50n) / 100n).toString()
  } else {
    const wei = usdCentsToWei(parseUsd(text), ethPrice)
    converted =
      wei == null
        ? null
        : Number(formatEther(wei)).toLocaleString('ro-RO', { useGrouping: false, maximumFractionDigits: 4 })
  }
  // Too small to show after rounding: keep the text rather than write 0.
  return converted && /[1-9]/.test(converted) ? converted : text
}

const initialForm = () => ({
  title: '',
  description: '',
  imageURI: '',
  goal: '1',
  currency: 'ETH',
  duration: '7',
  unit: 'days',
  milestones: [newMilestoneRow('Avans', '30'), newMilestoneRow('Finalizare', '70')],
})

// The new campaign's address comes from the CampaignCreated event in the receipt.
function createdCampaignAddress(receipt) {
  for (const log of receipt.logs) {
    const parsed = factoryInterface.parseLog(log)
    if (parsed?.name === 'CampaignCreated') return parsed.args.campaign
  }
  return null
}

// The goal in the other currency, at the current price.
function GoalHint({ inUsd, goal, ethPrice }) {
  if (!goal || !ethPrice) return null
  if (inUsd) {
    return (
      <small className="muted">
        ≈ {formatEth(goal)} ETH la prețul curent (1 ETH = {formatUsd(weiToUsdCents(10n ** 18n, ethPrice))}). Ținta în
        ETH se fixează la creare.
      </small>
    )
  }
  return <small className="muted">≈ {formatUsd(weiToUsdCents(goal, ethPrice), { approx: true })} la prețul curent</small>
}

export default function CreateCampaign() {
  const navigate = useNavigate()
  const { account } = useWallet()
  const { factory } = useContracts()
  const { price: ethPrice, status: priceStatus, reason: priceReason } = useEthPrice()

  const [form, setForm] = useState(initialForm)
  const [touched, setTouched] = useState({})

  const { errors, goal, goalUsd, duration, milestones } = validate(form, ethPrice)
  const valid = Object.keys(errors).length === 0
  const inUsd = form.currency === 'USD'

  const tx = useTransaction(
    factory && valid
      ? {
          contract: factory,
          // A USD goal is converted to wei by the contract, at the oracle's price, once.
          method: inUsd ? 'createCampaignUsd' : 'createCampaign',
          args: [
            form.title.trim(),
            form.description.trim(),
            form.imageURI.trim(),
            inUsd ? goalUsd : goal,
            BigInt(duration),
            // tuple[] (string title, uint16 bps): ethers encodes objects by field name
            milestones.milestones,
          ],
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
  const updateCurrency = (event) => {
    const currency = event.target.value
    setForm((f) => (f.currency === currency ? f : { ...f, currency, goal: convertGoal(f.goal, currency, ethPrice) }))
  }
  const updateMilestones = (rows) => {
    setForm((f) => ({ ...f, milestones: rows }))
    setTouched((t) => ({ ...t, milestones: true }))
  }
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
              <span>Țintă</span>
              <div className="input-group">
                <input value={form.goal} onChange={update('goal')} onBlur={touch('goal')} inputMode="decimal" />
                <select value={form.currency} onChange={updateCurrency} aria-label="Moneda țintei">
                  <option value="ETH">ETH</option>
                  {/* Without a price the USD option is disabled; if it was already chosen, it stays so the error explains why. */}
                  <option value="USD" disabled={!ethPrice && !inUsd}>
                    USD
                  </option>
                </select>
              </div>
              {showError('goal') ? (
                <small className="field__error">{errors.goal}</small>
              ) : (
                <GoalHint inUsd={inUsd} goal={goal} ethPrice={ethPrice} />
              )}
              {!ethPrice && (
                <small className="muted">
                  {priceStatus === 'loading' ? 'Se citește prețul ETH/USD de la oracol…' : priceReason}
                </small>
              )}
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

          <MilestoneEditor
            rows={form.milestones}
            checked={milestones}
            onChange={updateMilestones}
            showErrors={Boolean(touched.milestones)}
          />
          {touched.milestones && errors.milestones && <small className="field__error">{errors.milestones}</small>}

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
                  Țintă:{' '}
                  {inUsd ? (
                    <>
                      <strong>{goalUsd ? formatUsd(goalUsd) : '—'}</strong>
                      {goal && <span className="muted"> (≈ {formatEth(goal)} ETH)</span>}
                    </>
                  ) : (
                    <>
                      <strong>{goal ? formatEth(goal) : '—'} ETH</strong>
                      {goal && <UsdValue wei={goal} price={ethPrice} prefix=" (≈ " suffix=")" />}
                    </>
                  )}
                </span>
                <span className="muted">{errors.duration ? '—' : formatTimeLeft(duration)}</span>
              </div>
              <ol className="preview-milestones muted">
                {milestones.milestones.map((m, i) => (
                  <li key={form.milestones[i].id}>
                    {m.title || `Etapa ${i + 1}`} · {formatBps(m.bps)}%{i === 0 && ' (avans, fără vot)'}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
