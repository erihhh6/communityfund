import { BPS, MAX_MILESTONES } from './contracts'

let nextRowId = 0

// A row of the milestone editor; the id is only a React key.
export function newMilestoneRow(title, percent) {
  return { id: nextRowId++, title, percent }
}

// A percentage with at most 2 decimals, so it converts exactly to basis points.
const PERCENT_PATTERN = /^\d+([.,]\d{1,2})?$/

/**
 * Checks the editor rows against the rules in the Campaign constructor: 1 to MAX_MILESTONES milestones,
 * each with a title and a share > 0, the shares adding up to exactly 100%.
 *
 * Returns { milestones: [{ title, bps }] for createCampaign, rows: per-row errors, totalBps, error }.
 */
export function validateMilestones(rows) {
  const checked = rows.map((row) => {
    const errors = {}
    const title = row.title.trim()
    if (!title) errors.title = 'Fiecare etapă are nevoie de un titlu.'

    const text = row.percent.trim()
    const bps = PERCENT_PATTERN.test(text) ? Math.round(Number(text.replace(',', '.')) * 100) : 0
    if (bps <= 0 || bps > BPS) errors.percent = 'Procentul trebuie să fie între 0,01 și 100, cu cel mult 2 zecimale.'
    return { title, bps, errors }
  })

  const totalBps = checked.reduce((sum, m) => sum + m.bps, 0)
  let error = null
  if (rows.length === 0 || rows.length > MAX_MILESTONES) {
    error = `Campania trebuie să aibă între 1 și ${MAX_MILESTONES} etape.`
  } else if (checked.some((m) => m.errors.title || m.errors.percent)) {
    error = 'Completează titlul și procentul fiecărei etape.'
  } else if (totalBps !== BPS) {
    error = 'Procentele etapelor trebuie să însumeze exact 100%.'
  }

  return {
    milestones: checked.map(({ title, bps }) => ({ title, bps })),
    rows: checked.map((m) => m.errors),
    totalBps,
    error,
  }
}
