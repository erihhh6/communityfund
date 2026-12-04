import { ZeroAddress, isAddress } from 'ethers'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { describeError } from '../lib/errors'
import { fetchCampaign, sameAddress } from '../lib/contracts'
import { useContracts } from './useContracts'
import { useWallet } from './useWallet'

const HISTORY_EVENTS = ['Contributed', 'Withdrawn', 'Refunded']

function toEntry(event) {
  return {
    id: `${event.transactionHash}-${event.index}`,
    type: event.eventName,
    account: event.args[0],
    amount: event.args[1],
    blockNumber: event.blockNumber,
    index: event.index,
    txHash: event.transactionHash,
    timestamp: null,
  }
}

// Cele mai noi primele; fără dubluri (un event poate veni și din istoric, și live).
function mergeEntries(list, entries) {
  const byId = new Map(list.map((entry) => [entry.id, entry]))
  for (const entry of entries) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index)
}

/**
 * O campanie, cu istoricul ei din events (queryFilter + live), contribuția contului conectat
 * și NFT-ul Supporter primit pentru ea.
 */
export function useCampaign(address) {
  const { account, readProvider } = useWallet()
  const { factory, nft, campaignAt, blockTag, deployBlock } = useContracts()

  const valid = isAddress(address)
  const contract = useMemo(() => (valid ? campaignAt(address) : null), [valid, campaignAt, address])

  // Fiecare bucată de stare ține minte pentru ce (rețea, campanie, cont) a fost citită.
  // La schimbarea lor, valorile vechi nu mai sunt afișate, fără resetări explicite.
  const loadKey = valid && factory ? `${factory.target}/${address}` : null
  const accountKey = loadKey && account ? `${loadKey}/${account}` : null

  const [data, setData] = useState({ key: null, campaign: null, history: [], error: null })
  const [mine, setMine] = useState({ key: null, value: 0n })
  const [nftState, setNftState] = useState({ key: null, tokenId: null })

  const loaded = data.key === loadKey
  const campaign = loaded ? data.campaign : null
  const history = loaded ? data.history : []
  const error = !valid ? 'Adresa din link nu e o adresă Ethereum validă.' : loaded ? data.error : null
  const loading = Boolean(loadKey) && !loaded
  const myContribution = mine.key === accountKey ? mine.value : 0n
  const myNftId = nft && nftState.key === accountKey ? nftState.tokenId : null

  const refreshCampaign = useCallback(async () => {
    if (!loadKey) return
    const fresh = await fetchCampaign(contract, blockTag)
    setData((d) => (d.key === loadKey ? { ...d, campaign: fresh } : d))
  }, [loadKey, contract, blockTag])

  const fetchMine = useCallback(
    async () => ({ key: accountKey, value: await contract.contributions(account, { blockTag }) }),
    [accountKey, contract, account, blockTag],
  )

  // NFT-ul meu pentru campania asta: token-urile mint-ate către mine, filtrate după campaignOf.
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

  // Data fiecărui event vine din blocul lui; cerem fiecare bloc o singură dată.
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

  // Încărcarea inițială: validare, date, istoric (queryFilter de la blocul de deploy).
  useEffect(() => {
    if (!loadKey) return

    let cancelled = false
    async function load() {
      // Doar campaniile create prin factory: celelalte nu pot mint-a NFT-uri și nu le garantăm.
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

  // Observer: fiecare donație, retragere sau refund apare imediat în istoric și în sume.
  useEffect(() => {
    if (!loadKey) return
    const onEvent = async (...args) => {
      const payload = args[args.length - 1]
      const [entry] = await addTimestamps([toEntry(payload.log)])
      setData((d) => (d.key === loadKey ? { ...d, history: mergeEntries(d.history, [entry]) } : d))
      refresh().catch(() => {})
    }
    for (const name of HISTORY_EVENTS) contract.on(name, onEvent)
    return () => {
      for (const name of HISTORY_EVENTS) contract.off(name, onEvent)
    }
  }, [loadKey, contract, refresh, addTimestamps])

  return { campaign, contract, history, myContribution, myNftId, loading, error, refresh }
}
