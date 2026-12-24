import { BPS, MAX_MILESTONES } from '../lib/contracts'
import { formatBps } from '../lib/format'
import { newMilestoneRow } from '../lib/milestones'
import TrancheBar from './TrancheBar'

/**
 * Editor for the milestones of a new campaign: 1 to MAX_MILESTONES rows of title + percentage.
 * `rows` are { id, title, percent }; `checked` is what validateMilestones(rows) returned.
 */
export default function MilestoneEditor({ rows, checked, onChange, showErrors }) {
  const update = (id, field) => (event) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, [field]: event.target.value } : row)))
  const remove = (id) => onChange(rows.filter((row) => row.id !== id))
  const add = () => onChange([...rows, newMilestoneRow('', '')])

  const missingBps = BPS - checked.totalBps
  const tranches = checked.milestones
    .map(({ bps }, i) => ({ bps, status: i === 0 ? 'voting' : 'pending', text: `${i + 1} · ${formatBps(bps)}%` }))
    .filter((tranche) => tranche.bps > 0)
  if (missingBps > 0) tranches.push({ bps: missingBps, status: 'missing', text: `? ${formatBps(missingBps)}%` })

  return (
    <fieldset className="milestone-editor">
      <legend>Etape (milestone-uri)</legend>
      <p className="muted milestone-editor__help">
        Banii strânși rămân în contract și se eliberează pe etape. Prima etapă e un <strong>avans</strong>: o retragi
        imediat ce ținta e atinsă. Fiecare etapă următoare se plătește după ce publici o dovadă și donatorii votează,
        ponderat cu suma donată. Dacă „Nu” cântărește mai mult decât „Da”, campania se anulează, iar donatorii își
        recuperează restul banilor.
      </p>

      <TrancheBar tranches={tranches} label={`Etape: ${formatBps(checked.totalBps)}% din 100%`} />

      <ol className="milestone-editor__rows">
        {rows.map((row, i) => {
          const rowError = checked.rows[i].title || checked.rows[i].percent
          return (
            <li key={row.id} className="milestone-editor__row">
              <span className="milestone-editor__number">{i + 1}</span>
              <input
                aria-label={`Titlul etapei ${i + 1}`}
                value={row.title}
                onChange={update(row.id, 'title')}
                maxLength={80}
                placeholder={i === 0 ? 'ex. Avans' : 'ex. Cumpărarea materialelor'}
              />
              <div className="input-group">
                <input
                  aria-label={`Procentul etapei ${i + 1}`}
                  value={row.percent}
                  onChange={update(row.id, 'percent')}
                  inputMode="decimal"
                />
                <span className="input-group__suffix">%</span>
              </div>
              <button
                type="button"
                className="btn btn--small"
                onClick={() => remove(row.id)}
                disabled={rows.length === 1}
                aria-label={`Șterge etapa ${i + 1}`}
                title="Șterge etapa"
              >
                ✕
              </button>
              {showErrors && rowError && <small className="field__error milestone-editor__error">{rowError}</small>}
            </li>
          )
        })}
      </ol>

      <div className="milestone-editor__footer">
        <button type="button" className="btn btn--small" onClick={add} disabled={rows.length >= MAX_MILESTONES}>
          + Adaugă etapă
        </button>
        <span className={`milestone-editor__total${missingBps === 0 ? ' milestone-editor__total--ok' : ''}`}>
          Total: {formatBps(checked.totalBps)}%
          {missingBps > 0 && ` (mai lipsesc ${formatBps(missingBps)}%)`}
          {missingBps < 0 && ` (cu ${formatBps(-missingBps)}% peste)`}
        </span>
      </div>
      {rows.length >= MAX_MILESTONES && <small className="muted">Cel mult {MAX_MILESTONES} etape.</small>}
    </fieldset>
  )
}
