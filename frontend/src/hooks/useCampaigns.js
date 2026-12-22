import { useCallback, useEffect, useState } from 'react'
import { describeError } from '../lib/errors'
import { campaignInterface, fetchCampaign, sameAddress } from '../lib/contracts'
import { subscribe } from '../lib/subscribe'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

// Any contribution, paid tranche, vote request, vote, refund or matching received / returned, from any campaign.
const ACTIVITY_EVENTS = [
  'Contributed',
  'MilestoneReleased',
  'MilestoneVoteRequested',
  'Voted',
  'Refunded',
  'MatchingReceived',
  'MatchingReturned',
]
const ACTIVITY_FILTER = {
  topics: [ACTIVITY_EVENTS.map((name) => campaignInterface.getEvent(name).topicHash)],
}

/** All campaigns from the factory, newest first, updated live from events. */
export function useCampaigns() {
  const { readProvider } = useWallet()
  const { factory, campaignAt, blockTag } = useContracts()

  // The data remembers which factory it was read from: on a network switch, the old list disappears.
  const [data, setData] = useState({ factory: null, campaigns: [], error: null })
  const loaded = data.factory === factory
  const campaigns = loaded ? data.campaigns : []
  const error = loaded ? data.error : null
  const loading = Boolean(factory) && !loaded

  // Reloads a campaign. `add`: adds it if it is not in the list (newly created campaign).
  const reload = useCallback(
    async (address, { add = false } = {}) => {
      const fresh = await fetchCampaign(campaignAt(address), blockTag)
      setData((d) => {
        if (d.factory !== factory) return d
        const exists = d.campaigns.some((c) => sameAddress(c.address, address))
        if (!exists && !add) return d
        const list = exists ? d.campaigns.map((c) => (sameAddress(c.address, address) ? fresh : c)) : [fresh, ...d.campaigns]
        return { ...d, campaigns: list }
      })
    },
    [factory, campaignAt, blockTag],
  )

  useEffect(() => {
    if (!factory) return

    let cancelled = false
    factory
      .getCampaigns()
      .then((addresses) => Promise.all(addresses.map((address) => fetchCampaign(campaignAt(address), blockTag))))
      .then((list) => !cancelled && setData({ factory, campaigns: list.reverse(), error: null }))
      .catch((err) => !cancelled && setData({ factory, campaigns: [], error: describeError(err).message }))

    // Observer: new campaigns appear without a refresh...
    const onCreated = (campaign) => reload(campaign, { add: true }).catch(() => {})
    const stopCreated = subscribe(factory, 'CampaignCreated', onCreated)
    // ...and any activity in a campaign updates its card.
    const onActivity = (log) => reload(log.address).catch(() => {})
    const stopActivity = subscribe(readProvider, ACTIVITY_FILTER, onActivity)

    return () => {
      cancelled = true
      stopCreated()
      stopActivity()
    }
  }, [factory, readProvider, campaignAt, blockTag, reload])

  return { campaigns, loading, error, reload }
}
