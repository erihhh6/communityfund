import { ZeroAddress } from 'ethers'
import { useCallback, useEffect, useState } from 'react'
import { describeError } from '../lib/errors'
import { ROUND_EVENT_TOPICS, campaignInterface, fetchCampaign, fetchRound, fetchRoundProject } from '../lib/contracts'
import { subscribe } from '../lib/subscribe'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

// Campaign activity that can change a project's eligibility (amount raised, state) or its matching.
const CAMPAIGN_EVENTS = ['Contributed', 'MilestoneReleased', 'Voted', 'Refunded', 'MatchingReceived', 'MatchingReturned']
// Round events and campaign activity, from any address; the handler keeps only the current round's.
const LIVE_FILTER = {
  topics: [[...ROUND_EVENT_TOPICS, ...CAMPAIGN_EVENTS.map((name) => campaignInterface.getEvent(name).topicHash)]],
}
// One transaction often emits several events (a donation: Contributed + ContributionRecorded): one re-read.
const RELOAD_DELAY_MS = 300

/**
 * The factory's current matching round (the latest one, possibly ended), with its campaigns, updated
 * live from events:
 *   round:        fetchRound(...), or null when no round was ever started;
 *   projects:     [{ address, campaign, claimed, score, sumContrib, matching }], in registration order;
 *   factoryOwner: who can start a new round.
 */
export function useMatchingRound() {
  const { readProvider } = useWallet()
  const { factory, campaignAt, roundAt, blockTag } = useContracts()

  // The data remembers which factory (network) it was read from.
  const key = factory ? factory.target : null
  const [data, setData] = useState({ key: null, value: null, error: null })
  const [version, setVersion] = useState(0)
  const loaded = data.key === key
  const value = loaded ? data.value : null

  useEffect(() => {
    if (!factory) return
    let ignore = false
    let timer = null
    // The round and its campaigns (lowercase): only their events trigger a re-read.
    let watched = new Set()

    async function load() {
      const [roundAddress, factoryOwner] = await Promise.all([
        factory.currentRound({ blockTag }),
        factory.owner({ blockTag }),
      ])
      if (roundAddress === ZeroAddress) return { factoryOwner, round: null, projects: [] }

      const contract = roundAt(roundAddress)
      const round = await fetchRound(contract, blockTag)
      const projects = await Promise.all(
        round.projects.map(async (address) => {
          const [campaign, entry] = await Promise.all([
            fetchCampaign(campaignAt(address), blockTag),
            fetchRoundProject(contract, address, blockTag),
          ])
          return { address, campaign, ...entry }
        }),
      )
      return { factoryOwner, round, projects }
    }

    const read = () =>
      load().then(
        (fresh) => {
          if (ignore) return
          watched = new Set([fresh.round?.address, ...fresh.projects.map((p) => p.address)].filter(Boolean).map((a) => a.toLowerCase()))
          setData({ key, value: fresh, error: null })
        },
        // A failed re-read keeps the last data on screen, with the error.
        (err) => !ignore && setData((d) => ({ key, value: d.key === key ? d.value : null, error: describeError(err).message })),
      )
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(read, RELOAD_DELAY_MS)
    }
    const onLog = (log) => {
      if (watched.has(log.address.toLowerCase())) schedule()
    }

    read()
    // Observer: a new round, sponsorships, contributions, claims, and the campaigns' own activity.
    const stopRounds = subscribe(factory, 'RoundStarted', schedule)
    const stopLogs = subscribe(readProvider, LIVE_FILTER, onLog)
    return () => {
      ignore = true
      clearTimeout(timer)
      stopRounds()
      stopLogs()
    }
  }, [key, factory, readProvider, campaignAt, roundAt, blockTag, version])

  // Re-read now: after a deadline passes (no event marks it) or after a transaction.
  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  return {
    round: value?.round ?? null,
    projects: value?.projects ?? [],
    factoryOwner: value?.factoryOwner ?? null,
    loading: Boolean(key) && !loaded,
    error: loaded ? data.error : null,
    refresh,
  }
}
