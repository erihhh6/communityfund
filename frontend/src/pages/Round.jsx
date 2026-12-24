import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Address from '../components/Address'
import Countdown from '../components/Countdown'
import PoolScene from '../components/PoolScene'
import PoolSplit from '../components/PoolSplit'
import ProgressBar from '../components/ProgressBar'
import TxAction from '../components/TxAction'
import UsdValue from '../components/UsdValue'
import { useContracts } from '../hooks/useContracts'
import { useCountdown } from '../hooks/useCountdown'
import { useEthPrice } from '../hooks/useEthPrice'
import { useMatchingRound } from '../hooks/useMatchingRound'
import { useNow } from '../hooks/useNow'
import { useTransaction } from '../hooks/useTransaction'
import { useWallet } from '../hooks/useWallet'
import {
  MATCHING_STATUS_LABELS,
  MAX_DURATION,
  MIN_DURATION,
  canClaimMatching,
  matchingStatus,
  poolSharePercent,
  progressPercent,
  roundDeadline,
  roundPhase,
  sameAddress,
} from '../lib/contracts'
import {
  DURATION_UNITS,
  durationSeconds,
  formatDate,
  formatEth,
  formatPercent,
  formatUsd,
  parseEth,
  pluralRo,
  weiToUsdCents,
} from '../lib/format'

const PHASE_LABELS = { open: 'Deschisă', claiming: 'Încheiată', closed: 'Închisă' }
const PHASE_BADGES = { open: 'active', claiming: 'progress', closed: 'cancelled' }
const STATUS_BADGES = { claimed: 'success', eligible: 'progress', funding: 'active', ineligible: 'failed' }
const QUICK_AMOUNTS = ['0.1', '0.5', '1', '3']

// ------------------------------------------------------------------ round status

function RoundStatus({ round, phase, projectCount, onExpire }) {
  return (
    <section className="panel">
      <div className="card__tags">
        <span className={`badge badge--${PHASE_BADGES[phase]}`}>Runda: {PHASE_LABELS[phase].toLowerCase()}</span>
      </div>
      {phase === 'open' && (
        <p className="deadline">
          Runda e deschisă: donațiile contează la matching încă{' '}
          <strong>
            <Countdown campaign={round} until={roundDeadline(round, phase)} onExpire={onExpire} />
          </strong>{' '}
          <span className="muted">· până la {formatDate(round.endTime)}</span>
        </p>
      )}
      {phase === 'claiming' && (
        <p className="deadline deadline--warning">
          Runda s-a încheiat. Campaniile eligibile își pot revendica matching-ul până la{' '}
          <strong>{formatDate(round.claimDeadline)}</strong> (mai sunt{' '}
          <Countdown campaign={round} until={roundDeadline(round, phase)} onExpire={onExpire} />
          ).
        </p>
      )}
      {phase === 'closed' && (
        <p className="deadline deadline--closed">
          Runda e închisă: perioada de revendicare s-a încheiat pe {formatDate(round.claimDeadline)}. Ce n-a fost
          revendicat poate fi recuperat de proprietar.
        </p>
      )}

      <dl className="facts facts--compact">
        <div>
          <dt>Proiecte</dt>
          <dd>{projectCount}</dd>
        </div>
        <div>
          <dt>Început</dt>
          <dd>{formatDate(round.startTime)}</dd>
        </div>
        <div>
          <dt>Final (donații și sponsorizări)</dt>
          <dd>{formatDate(round.endTime)}</dd>
        </div>
        <div>
          <dt>Revendicări până la</dt>
          <dd>{formatDate(round.claimDeadline)}</dd>
        </div>
        <div>
          <dt>Contract</dt>
          <dd>
            <Address value={round.address} />
          </dd>
        </div>
      </dl>
    </section>
  )
}

// ------------------------------------------------------------------ projects

function ProjectRow({ project, tone, round, roundContract, phase, ethPrice, onChanged }) {
  const { campaign } = project
  const status = matchingStatus(campaign, project, phase)
  const claimable = canClaimMatching(campaign, project, phase)
  const percent = progressPercent(campaign)
  const share = poolSharePercent(project.score, round.totalScore)
  // A campaign's state changes lazily (it fails or is cancelled with no event): re-read at its next deadline.
  useCountdown(campaign, campaign.nextDeadline, onChanged)

  const claimTx = useTransaction(
    claimable ? { contract: roundContract, method: 'claimMatching', args: [campaign.address] } : null,
    { onConfirmed: onChanged },
  )

  let matchingLabel = 'Matching final'
  if (phase === 'open') matchingLabel = 'Matching estimat'
  else if (status === 'claimed') matchingLabel = 'Matching primit'

  return (
    <li className="round-project">
      <div className="round-project__head">
        <Link to={`/campaign/${campaign.address}`} className="round-project__title">
          <span className={`dot tone-${tone}`} aria-hidden="true" />
          {campaign.title}
        </Link>
        <span className={`badge badge--${STATUS_BADGES[status]}`}>{MATCHING_STATUS_LABELS[status]}</span>
      </div>
      <ProgressBar percent={percent} />
      <dl className="round-project__stats">
        <div>
          <dt>Strâns / țintă</dt>
          <dd>
            {formatEth(campaign.raised)} / {formatEth(campaign.goal)} ETH <span className="muted">({percent}%)</span>
          </dd>
        </div>
        <div>
          <dt>Donatori</dt>
          <dd>{campaign.backersCount}</dd>
        </div>
        <div>
          <dt>Cota din fond</dt>
          <dd>{formatPercent(share)}</dd>
        </div>
        <div>
          <dt>{matchingLabel}</dt>
          <dd>
            <strong className="round-project__match">
              {phase === 'open' ? '≈ ' : ''}
              {formatEth(project.matching)} ETH
            </strong>{' '}
            <UsdValue wei={project.matching} price={ethPrice} />
          </dd>
        </div>
      </dl>
      {(claimable || claimTx.status !== 'idle') && (
        <TxAction
          tx={claimTx}
          label="Revendică matching-ul"
          description={`Trimite ${formatEth(project.matching)} ETH din fond în contractul campaniei (claimMatching). Oricine poate trimite tranzacția.`}
        />
      )}
    </li>
  )
}

function ProjectList({ projects, round, roundContract, phase, ethPrice, onChanged }) {
  return (
    <section className="round-projects">
      <h2>
        Proiectele rundei{' '}
        <span className="live" title="Se actualizează singur din events">
          live
        </span>
      </h2>
      {projects.length === 0 ? (
        <p className="empty">
          Nicio campanie în rundă încă. Campaniile create cât runda e deschisă participă automat.{' '}
          {phase === 'open' && <Link to="/create">Creează o campanie</Link>}
        </p>
      ) : (
        <ul className="round-projects__list">
          {projects.map((project, i) => (
            <ProjectRow
              key={project.address}
              project={project}
              tone={i % 5}
              round={round}
              roundContract={roundContract}
              phase={phase}
              ethPrice={ethPrice}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ formula

// Three campaigns that raise the same amount; `backers` coins of area proportional to `each` ETH.
const RAISED = 4
const EXAMPLE = [
  { backers: 16, each: 0.25, donations: '16 donatori × 0,25 ETH', sum: '16 × 0,5 = 8', score: '8² − 4 = 60', match: 7.5 },
  { backers: 4, each: 1, donations: '4 donatori × 1 ETH', sum: '4 × 1 = 4', score: '4² − 4 = 12', match: 1.5 },
  { backers: 1, each: 4, donations: '1 donator × 4 ETH', sum: '√4 = 2', score: '2² − 4 = 0', match: 0 },
]
const LARGEST = RAISED + EXAMPLE[0].match

function ExampleRow({ row }) {
  const match = `${row.match > 0 ? '+' : ''}${row.match.toLocaleString('ro-RO')} ETH`
  return (
    <li className="example__row">
      <div className="example__backers">
        <span className="example__coins" aria-hidden="true">
          {Array.from({ length: row.backers }, (_, i) => (
            <i key={i} style={{ width: 26 * Math.sqrt(row.each), height: 26 * Math.sqrt(row.each) }} />
          ))}
        </span>
        <strong>{row.donations}</strong>
      </div>
      <div className="example__result">
        <div className="example__bar" aria-hidden="true">
          <span className="example__raised" style={{ width: `${(RAISED / LARGEST) * 100}%` }}>
            {RAISED} ETH
          </span>
          {row.match > 0 && <span className="example__match" style={{ width: `${(row.match / LARGEST) * 100}%` }} />}
        </div>
        <p>
          <strong className="example__amount">{match}</strong> matching{' '}
          <span className="muted">
            · Σ √c: {row.sum} · scor: {row.score}
          </span>
        </p>
      </div>
    </li>
  )
}

function Formula() {
  return (
    <section className="formula">
      <h2>Cum se împarte fondul</h2>
      <div className="formula__grid">
        <div className="formula__text">
          <p>
            Pentru fiecare campanie, contractul calculează un scor din donațiile primite cât runda e deschisă. Dacă{' '}
            <em>
              c<sub>i</sub>
            </em>{' '}
            e totalul donat de donatorul <em>i</em>:
          </p>
          <p className="formula__expr">
            scor = (Σ √c<sub>i</sub>)² − Σ c<sub>i</sub>
          </p>
          <p>
            La final, fondul se împarte proporțional cu scorurile: <strong>matching = fond × scor / suma scorurilor</strong>.
          </p>
          <p>
            Scorul măsoară câți oameni susțin proiectul, nu cât de mari sunt donațiile. Un singur donator nu aduce niciun
            matching, oricât ar dona: (√c)² − c = 0.
          </p>
        </div>

        <div className="panel example">
          <h3>Aceeași sumă strânsă, matching diferit</h3>
          <p className="muted">
            Exemplu: un fond de 9 ETH și trei campanii care strâng câte 4 ETH. Suma scorurilor e 60 + 12 + 0 = 72.
          </p>
          <ul className="example__rows">
            {EXAMPLE.map((row) => (
              <ExampleRow key={row.backers} row={row} />
            ))}
          </ul>
        </div>
      </div>
      <p className="muted formula__note">
        Matching-ul se revendică după finalul rundei, doar pentru campaniile care și-au atins ținta și nu sunt anulate.
        Ajunge în contractul campaniei și se eliberează pe etape, ca donațiile. Dacă o campanie e anulată ulterior, partea
        nefolosită din matching se întoarce în rundă, nu la donatori.
      </p>
    </section>
  )
}

// ------------------------------------------------------------------ sponsor and owner forms

function SponsorPanel({ roundContract, ethPrice, onDone }) {
  const [amount, setAmount] = useState('1')
  const value = parseEth(amount)
  const fundTx = useTransaction(value ? { contract: roundContract, method: 'fund', value } : null, {
    onConfirmed: onDone,
  })

  return (
    <section className="panel">
      <h2>Sponsorizează runda</h2>
      <p className="muted">
        Oricine poate adăuga ETH în fondul de matching. La final, fondul se împarte între campanii după formula
        quadratică.
      </p>
      <label className="field field--amount">
        <span>Sumă (ETH)</span>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
        {amount && !value && <small className="field__error">Introdu o sumă mai mare decât 0.</small>}
        {value && ethPrice && (
          <small className="muted">≈ {formatUsd(weiToUsdCents(value, ethPrice), { approx: true })} la prețul curent</small>
        )}
      </label>
      <div className="chips">
        {QUICK_AMOUNTS.map((quick) => (
          <button key={quick} type="button" className="chip" aria-pressed={amount === quick} onClick={() => setAmount(quick)}>
            {quick}
          </button>
        ))}
      </div>
      <TxAction tx={fundTx} label="Sponsorizează" description="Apelează fund() pe contractul rundei." />
    </section>
  )
}

function DurationField({ label, value, unit, onValue, onUnit, error }) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-group">
        <input value={value} onChange={(event) => onValue(event.target.value)} inputMode="decimal" />
        <select value={unit} onChange={(event) => onUnit(event.target.value)}>
          {Object.entries(DURATION_UNITS).map(([key, option]) => (
            <option key={key} value={key}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {error && <small className="field__error">{error}</small>}
    </label>
  )
}

// Short periods on anvil, for the demo; days elsewhere.
const defaultRoundForm = (local) =>
  local
    ? { duration: '10', unit: 'minutes', claim: '30', claimUnit: 'minutes' }
    : { duration: '14', unit: 'days', claim: '7', claimUnit: 'days' }

function StartRoundPanel({ factory, local, onDone }) {
  const [form, setForm] = useState(() => defaultRoundForm(local))
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }))

  const duration = durationSeconds(form.duration, form.unit)
  const claimPeriod = durationSeconds(form.claim, form.claimUnit)
  const durationError =
    !Number.isFinite(duration) || duration < MIN_DURATION || duration > MAX_DURATION
      ? 'Durata trebuie să fie între 1 minut și 90 de zile.'
      : null
  const claimError = !Number.isFinite(claimPeriod) || claimPeriod <= 0 ? 'Perioada trebuie să fie mai mare decât 0.' : null
  const valid = !durationError && !claimError

  const startTx = useTransaction(
    valid ? { contract: factory, method: 'startRound', args: [BigInt(duration), BigInt(claimPeriod)] } : null,
    { onConfirmed: onDone },
  )

  return (
    <section className="panel panel--highlight">
      <h2>Pornește o rundă nouă</h2>
      <p className="muted">
        Doar campaniile create cât runda e deschisă participă la ea. După final, campaniile eligibile au la dispoziție
        perioada de revendicare.
      </p>
      <DurationField
        label="Durata rundei"
        value={form.duration}
        unit={form.unit}
        onValue={set('duration')}
        onUnit={set('unit')}
        error={durationError}
      />
      <DurationField
        label="Perioada de revendicare"
        value={form.claim}
        unit={form.claimUnit}
        onValue={set('claim')}
        onUnit={set('claimUnit')}
        error={claimError}
      />
      <TxAction tx={startTx} label="Pornește runda" description="Apelează startRound() pe CampaignFactory (doar owner-ul)." />
    </section>
  )
}

function ReclaimPanel({ round, roundContract, onDone }) {
  const reclaimTx = useTransaction(round.balance > 0n ? { contract: roundContract, method: 'reclaimLeftover' } : null, {
    onConfirmed: onDone,
  })
  return (
    <section className="panel">
      <h2>Recuperează restul</h2>
      <p>
        {round.balance > 0n
          ? `În rundă au rămas ${formatEth(round.balance)} ETH: partea campaniilor eșuate, anulate sau nerevendicate la timp, plus matching-ul returnat.`
          : 'Nu a rămas nimic de recuperat în rundă.'}
      </p>
      <TxAction tx={reclaimTx} label="Recuperează restul" description="Apelează reclaimLeftover() pe contractul rundei." />
    </section>
  )
}

// ------------------------------------------------------------------ page

export default function Round() {
  const { account, wrongNetwork, chainId } = useWallet()
  const { factory, roundAt } = useContracts()
  const { round, projects, factoryOwner, loading, error, refresh } = useMatchingRound()
  const { price: ethPrice } = useEthPrice()
  const now = useNow()

  const roundAddress = round?.address ?? null
  const roundContract = useMemo(() => (roundAddress ? roundAt(roundAddress) : null), [roundAddress, roundAt])
  const phase = round ? roundPhase(round, now) : null

  const canTransact = Boolean(account) && !wrongNetwork
  const isFactoryOwner = canTransact && sameAddress(account, factoryOwner)
  const isRoundOwner = canTransact && Boolean(round) && sameAddress(account, round.owner)
  const showStart = isFactoryOwner && phase !== 'open'
  // Largest matching first: the formula's effect is visible at a glance.
  const sorted = [...projects].sort((a, b) => (b.matching > a.matching ? 1 : b.matching < a.matching ? -1 : 0))

  return (
    <>
      <section className="round-hero">
        <div className="round-hero__text">
          <h1>Runda de matching</h1>
          <p>
            Un fond comun, pus de sponsori, se împarte între campaniile din rundă după formula de <em>quadratic funding</em>:
            proiectele susținute de mulți donatori primesc mai mult decât cele susținute de puțini donatori mari.
          </p>
          {round && (
            <dl className="hero__stats">
              <div>
                <dt>ETH în fond</dt>
                <dd>{formatEth(round.pool, 2)}</dd>
              </div>
              <div>
                <dt>{projects.length === 1 ? 'campanie' : 'campanii'}</dt>
                <dd>{projects.length}</dd>
              </div>
              {phase !== 'closed' && (
                <div>
                  <dt>{phase === 'open' ? 'până la final' : 'pentru revendicări'}</dt>
                  <dd>
                    <Countdown campaign={round} until={roundDeadline(round, phase)} />
                  </dd>
                </div>
              )}
            </dl>
          )}
        </div>
        <PoolScene />
        {round && <PoolSplit projects={sorted} totalScore={round.totalScore} />}
      </section>

      {error && <p className="banner banner--error banner--inline">{error}</p>}
      {loading && <p className="muted">Se încarcă runda…</p>}

      {!loading && !round && !error && (
        <div className="details__grid">
          <div>
            <p className="empty">
              Nu există încă nicio rundă de matching.
              {!isFactoryOwner && ' Proprietarul platformei poate porni una; campaniile create cât e deschisă participă automat.'}
            </p>
          </div>
          <aside className="details__side">
            {isFactoryOwner && <StartRoundPanel factory={factory} local={chainId === 31337} onDone={refresh} />}
          </aside>
        </div>
      )}

      {round && (
        <div className="details__grid">
          <div>
            <ProjectList
              projects={sorted}
              round={round}
              roundContract={roundContract}
              phase={phase}
              ethPrice={ethPrice}
              onChanged={refresh}
            />
          </div>

          <aside className="details__side">
            <RoundStatus
              round={round}
              phase={phase}
              projectCount={pluralRo(projects.length, 'campanie', 'campanii')}
              onExpire={refresh}
            />
            {!account && (
              <p className="hint">Conectează portofelul ca să sponsorizezi runda sau să revendici matching-ul unei campanii.</p>
            )}
            {canTransact && phase === 'open' && (
              <SponsorPanel roundContract={roundContract} ethPrice={ethPrice} onDone={refresh} />
            )}
            {isRoundOwner && phase === 'closed' && (
              <ReclaimPanel round={round} roundContract={roundContract} onDone={refresh} />
            )}
            {showStart && <StartRoundPanel factory={factory} local={chainId === 31337} onDone={refresh} />}
          </aside>
        </div>
      )}

      {!loading && <Formula />}
    </>
  )
}
