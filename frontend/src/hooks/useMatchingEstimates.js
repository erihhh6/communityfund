import { useEffect, useState } from 'react'
import { ROUND_EVENT_TOPICS } from '../lib/contracts'
import { subscribe } from '../lib/subscribe'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

// Events from any round; the handler keeps only those of the rounds on the page.
const ROUND_FILTER = { topics: [ROUND_EVENT_TOPICS] }
const RELOAD_DELAY_MS = 500
const EMPTY = new Map()

/**
 * matchingOf(campaign) for every campaign in a round, for the cards on the home page: one read per
 * campaign, shared by the page, repeated only when a round emits an event (not on a timer, not per card).
 * Returns a Map: lowercase campaign address → wei.
 */
export function useMatchingEstimates(campaigns) {
  const { readProvider } = useWallet()
  const { roundAt, blockTag } = useContracts()

  // "round:campaign" pairs. It changes only when a campaign is added, not on every card update.
  const pairs = campaigns
    .filter((c) => c.round)
    .map((c) => `${c.round}:${c.address}`)
    .sort()
    .join(',')
  const [data, setData] = useState({ key: null, value: EMPTY })

  useEffect(() => {
    if (!pairs) return
    let ignore = false
    let timer = null
    const entries = pairs.split(',').map((pair) => pair.split(':'))
    const rounds = new Set(entries.map(([round]) => round.toLowerCase()))

    const read = () =>
      Promise.all(
        entries.map(async ([round, campaign]) => [
          campaign.toLowerCase(),
          await roundAt(round).matchingOf(campaign, { blockTag }),
        ]),
      )
        .then((list) => !ignore && setData({ key: pairs, value: new Map(list) }))
        .catch(() => {})
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(read, RELOAD_DELAY_MS)
    }
    const onLog = (log) => {
      if (rounds.has(log.address.toLowerCase())) schedule()
    }

    read()
    const stop = subscribe(readProvider, ROUND_FILTER, onLog)
    return () => {
      ignore = true
      clearTimeout(timer)
      stop()
    }
  }, [pairs, readProvider, roundAt, blockTag])

  return pairs && data.key === pairs ? data.value : EMPTY
}
