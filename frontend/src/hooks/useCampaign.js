import { ZeroAddress, isAddress } from 'ethers'
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { describeError } from '../lib/errors'
import { fetchCampaign, sameAddress } from '../lib/contracts'
import { subscribe } from '../lib/subscribe'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

const HISTORY_EVENTS = [
  'Contributed',
  'MilestoneReleased',
  'MilestoneVoteRequested',
  'Voted',
  'Refunded',
  'MatchingReceived',
  'MatchingReturned',
]

// An event → a history entry. Fields an event does not have stay null.
function toEntry(event) {
  const args = event.args.toObject()
  return {
    id: `${event.transactionHash}-${event.index}`,
    type: event.eventName,
    account: args.backer ?? null,
    // ETH amount: donated, released, refunded, or matching received / returned; for a vote, its weight
    amount: args.amount ?? args.weight ?? null,
    // `index` in the milestone events is the milestone's index
    milestone: args.index != null ? Number(args.index) : null,
    approve: args.approve ?? null,
    proofURI: args.proofURI ?? null,
    blockNumber: event.blockNumber,
    index: event.index,
    txHash: event.transactionHash,
    timestamp: null,
  }
}

// Newest first; no duplicates (an event can arrive both from history and live).
function mergeEntries(list, entries) {
  const byId = new Map(list.map((entry) => [entry.id, entry]))
  for (const entry of entries) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index)
}

const NO_ACCOUNT_DATA = { contribution: 0n, refundable: 0n, votedOn: null, voted: false }

/**
 * A campaign, with its milestones, its event history (queryFilter + live) and, for the connected
 * account: the contribution, what refund() would return, whether it voted on the current milestone
 * and the Supporter NFT received for it.
 */
export function useCampaign(address) {
  const { account, readProvider } = useWallet()
  const { factory, nft, campaignAt, blockTag, deployBlock } = useContracts()

  const valid = isAddress(address)
  const contract = useMemo(() => (valid ? campaignAt(address) : null), [valid, campaignAt, address])

  // Each piece of state remembers what (network, campaign, account) it was read for.
  // When those change, stale values stop being shown, without explicit resets.
  const loadKey = valid && factory ? `${factory.target}/${address}` : null
  const accountKey = loadKey && account ? `${loadKey}/${account}` : null

  const [data, setData] = useState({ key: null, campaign: null, history: [], error: null })
  const [mine, setMine] = useState({ key: null, value: NO_ACCOUNT_DATA })
  const [nftState, setNftState] = useState({ key: null, tokenId: null })

  const loaded = data.key === loadKey
  const campaign = loaded ? data.campaign : null
  const history = loaded ? data.history : []
  const error = !valid ? 'Adresa din link nu e o adresă Ethereum validă.' : loaded ? data.error : null
  const loading = Boolean(loadKey) && !loaded
  const myData = mine.key === accountKey ? mine.value : NO_ACCOUNT_DATA
  const myNftId = nft && nftState.key === accountKey ? nftState.tokenId : null

  // My vote on the current milestone: `hasVoted` says whether I voted, the Voted event says how.
  const current = campaign?.claimedCount
  const myVoteEvent = history.find(
    (entry) => entry.type === 'Voted' && entry.milestone === current && sameAddress(entry.account, account),
  )
  const votedCurrent = Boolean(myVoteEvent) || (myData.votedOn === current && myData.voted)
  const myVote = votedCurrent ? { approve: myVoteEvent?.approve ?? null, weight: myVoteEvent?.amount ?? null } : null

  const refreshCampaign = useCallback(async () => {
    if (!loadKey) return
    const fresh = await fetchCampaign(contract, blockTag)
    setData((d) => (d.key === loadKey ? { ...d, campaign: fresh } : d))
  }, [loadKey, contract, blockTag])

  const fetchMine = useCallback(async () => {
    const votedOn = await contract.claimedCount({ blockTag })
    const [contribution, refundable, voted] = await Promise.all([
      contract.contributions(account, { blockTag }),
      contract.refundableOf(account, { blockTag }),
      contract.hasVoted(votedOn, account, { blockTag }),
    ])
    return { key: accountKey, value: { contribution, refundable, votedOn: Number(votedOn), voted } }
  }, [accountKey, contract, account, blockTag])

  // My NFT for this campaign: tokens minted to me, filtered by campaignOf.
  const fetchNft = useCallback(async () => {
    const mints = await nft.queryFilter(nft.filters.Transfer(ZeroAddress, account), deployBlock)
    for (const mint of mints) {
      const tokenId = mint.args.tokenId
      const [campaignOf, owner] = await Promise.all([nft.campaignOf(tokenId), nft.ownerOf(tokenId)])
      if (sameAddress(campaignOf, address) && sameAddress(owner, account)) return { key: accountKey, tokenId }
    }
    return { key: accountKey, tokenId: null }
  }, [accountKey, nft, account, address, deployBlock])

  const refreshMine = useCallback(async () => {
    if (accountKey) setMine(await fetchMine())
  }, [accountKey, fetchMine])

  const refreshNft = useCallback(async () => {
    if (accountKey && nft) setNftState(await fetchNft())
  }, [accountKey, nft, fetchNft])

  const refresh = useCallback(
    () => Promise.all([refreshCampaign(), refreshMine(), refreshNft()]),
    [refreshCampaign, refreshMine, refreshNft],
  )

  // Each event's date comes from its block; each block is fetched only once.
  const addTimestamps = useCallback(
    async (entries) => {
      const blocks = [...new Set(entries.map((entry) => entry.blockNumber))]
      const timestamps = new Map(
        await Promise.all(blocks.map(async (n) => [n, (await readProvider.getBlock(n))?.timestamp ?? null])),
      )
      return entries.map((entry) => ({ ...entry, timestamp: timestamps.get(entry.blockNumber) }))
    },
    [readProvider],
  )

  // Initial load: validation, data, history (queryFilter from the deployment block).
  useEffect(() => {
    if (!loadKey) return

    let cancelled = false
    async function load() {
      // Only campaigns created through the factory: others cannot mint NFTs and we do not vouch for them.
      if (!(await factory.isCampaign(address))) {
        throw new Error('Această adresă nu e o campanie creată de CampaignFactory pe rețeaua curentă.')
      }
      const [fresh, events] = await Promise.all([
        fetchCampaign(contract, blockTag),
        Promise.all(HISTORY_EVENTS.map((name) => contract.queryFilter(contract.filters[name](), deployBlock))),
      ])
      const entries = await addTimestamps(events.flat().map(toEntry))
      return { key: loadKey, campaign: fresh, history: mergeEntries([], entries), error: null }
    }

    load()
      .catch((err) => ({ key: loadKey, campaign: null, history: [], error: describeError(err).message }))
      .then((result) => !cancelled && setData(result))
    return () => {
      cancelled = true
    }
  }, [loadKey, factory, address, contract, blockTag, deployBlock, addTimestamps])

  useEffect(() => {
    if (!accountKey) return
    let ignore = false
    fetchMine()
      .then((state) => !ignore && setMine(state))
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [accountKey, fetchMine])

  useEffect(() => {
    if (!accountKey || !nft) return
    let ignore = false
    fetchNft()
      .then((state) => !ignore && setNftState(state))
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [accountKey, nft, fetchNft])

  // `refresh` changes when the account connects; that alone should not restart the subscription below.
  const refreshOnEvent = useEffectEvent(() => refresh().catch(() => {}))

  // Observer: every contribution, tranche, vote request, vote or refund shows up immediately
  // in the history, the totals and the milestones.
  useEffect(() => {
    if (!loadKey) return
    const onEvent = async (...args) => {
      const payload = args[args.length - 1]
      const [entry] = await addTimestamps([toEntry(payload.log)])
      setData((d) => (d.key === loadKey ? { ...d, history: mergeEntries(d.history, [entry]) } : d))
      refreshOnEvent()
    }
    return subscribe(contract, HISTORY_EVENTS, onEvent)
  }, [loadKey, contract, addTimestamps])

  return {
    campaign,
    contract,
    history,
    myContribution: myData.contribution,
    myRefundable: myData.refundable,
    myVote,
    myNftId,
    loading,
    error,
    refresh,
  }
}
