import { ZeroAddress } from 'ethers'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ROUND_EVENT_TOPICS, fetchRound, fetchRoundProject } from '../lib/contracts'
import { subscribe } from '../lib/subscribe'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

const RELOAD_DELAY_MS = 300
const ESTIMATE_DEBOUNCE_MS = 300

/**
 * The matching round of a campaign (`campaign.round`), as seen from that campaign, updated live from
 * the round's events. null while loading and for campaigns that are not in a round.
 *
 *   round:    fetchRound(...): pool, time limits;
 *   project:  { claimed, score, sumContrib, matching }: the campaign's entry in the round;
 *   returned: whether the campaign already sent its unused matching back (after a cancellation);
 *   contract: the MatchingRound contract, for transactions.
 */
export function useCampaignMatching(campaign) {
  const { readProvider } = useWallet()
  const { campaignAt, roundAt, blockTag } = useContracts()
  const roundAddress = campaign?.round ?? null
  const campaignAddress = campaign?.address ?? null

  const contract = useMemo(() => (roundAddress ? roundAt(roundAddress) : null), [roundAddress, roundAt])
  const key = contract ? `${roundAddress}/${campaignAddress}` : null
  const [data, setData] = useState({ key: null, value: null })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!key) return
    let ignore = false
    let timer = null

    const read = () =>
      Promise.all([
        fetchRound(contract, blockTag),
        fetchRoundProject(contract, campaignAddress, blockTag),
        campaignAt(campaignAddress).matchingReturned({ blockTag }),
      ])
        .then(([round, project, returned]) => !ignore && setData({ key, value: { round, project, returned } }))
        .catch(() => {})
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(read, RELOAD_DELAY_MS)
    }

    read()
    // Any contribution to any campaign of the round changes this campaign's share of the pool.
    const filter = { address: roundAddress, topics: [ROUND_EVENT_TOPICS] }
    const stop = subscribe(readProvider, filter, schedule)
    return () => {
      ignore = true
      clearTimeout(timer)
      stop()
    }
  }, [key, contract, roundAddress, campaignAddress, readProvider, campaignAt, blockTag, version])

  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const value = key && data.key === key ? data.value : null

  return useMemo(() => (value ? { ...value, contract, refresh } : null), [value, contract, refresh])
}

/**
 * How much matching a donation of `value` wei from `account` would add to the campaign right now:
 * estimateMatching(campaign, account, value) − matchingOf(campaign). `matching` is the result of
 * useCampaignMatching. null until read, or when `enabled` is false. The campaign's current matching
 * is part of the key: when another donation changes it, the estimate is read again.
 */
export function useDonationMatching(matching, campaignAddress, account, value, enabled) {
  const { blockTag } = useContracts()
  const contract = matching?.contract ?? null
  const current = matching?.project.matching ?? null
  const key = enabled && contract && value ? `${contract.target}/${campaignAddress}/${account}/${value}/${current}` : null
  const [data, setData] = useState({ key: null, extra: null })

  useEffect(() => {
    if (!key) return
    let ignore = false
    // debounce: do not call the node on every keystroke
    const timer = setTimeout(() => {
      Promise.all([
        contract.estimateMatching(campaignAddress, account ?? ZeroAddress, value, { blockTag }),
        contract.matchingOf(campaignAddress, { blockTag }),
      ])
        .then(([after, before]) => !ignore && setData({ key, extra: after > before ? after - before : 0n }))
        .catch(() => {})
    }, ESTIMATE_DEBOUNCE_MS)
    return () => {
      ignore = true
      clearTimeout(timer)
    }
  }, [key, contract, campaignAddress, account, value, blockTag])

  return key && data.key === key ? data.extra : null
}
