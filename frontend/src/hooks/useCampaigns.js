import { useCallback, useEffect, useState } from 'react'
import { describeError } from '../lib/errors'
import { campaignInterface, fetchCampaign, sameAddress } from '../lib/contracts'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

// Orice donație, retragere sau refund, din oricare campanie.
const ACTIVITY_FILTER = {
  topics: [
    ['Contributed', 'Withdrawn', 'Refunded'].map((name) => campaignInterface.getEvent(name).topicHash),
  ],
}

/** Toate campaniile din factory, cele mai noi primele, actualizate live din events. */
export function useCampaigns() {
  const { readProvider } = useWallet()
  const { factory, campaignAt, blockTag } = useContracts()

  // Datele țin minte factory-ul din care au fost citite: la schimbarea rețelei, lista veche dispare.
  const [data, setData] = useState({ factory: null, campaigns: [], error: null })
  const loaded = data.factory === factory
  const campaigns = loaded ? data.campaigns : []
  const error = loaded ? data.error : null
  const loading = Boolean(factory) && !loaded

  // Recitește o campanie. `add`: o adaugă dacă nu e în listă (campanie nou creată).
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

    // Observer: campaniile noi apar fără refresh...
    const onCreated = (campaign) => reload(campaign, { add: true }).catch(() => {})
    factory.on('CampaignCreated', onCreated)
    // ...iar donațiile, retragerile și refund-urile actualizează cardul campaniei respective.
    const onActivity = (log) => reload(log.address).catch(() => {})
    readProvider.on(ACTIVITY_FILTER, onActivity)

    return () => {
      cancelled = true
      factory.off('CampaignCreated', onCreated)
      readProvider.off(ACTIVITY_FILTER, onActivity)
    }
  }, [factory, readProvider, campaignAt, blockTag, reload])

  return { campaigns, loading, error, reload }
}
