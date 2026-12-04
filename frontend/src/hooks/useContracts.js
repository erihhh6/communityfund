import { useCallback, useEffect, useMemo, useState } from 'react'
import { campaignContract, factoryContract, nftContract } from '../lib/contracts'
import { useWallet } from './useWallet'

/** Instanțele de contracte pentru rețeaua curentă, legate de provider-ul de citire. */
export function useContracts() {
  const { readProvider, deployment, network } = useWallet()

  const factory = useMemo(
    () => (deployment ? factoryContract(deployment.factory, readProvider) : null),
    [deployment, readProvider],
  )

  const campaignAt = useCallback((address) => campaignContract(address, readProvider), [readProvider])

  // Adresa NFT-ului nu e în deployments/*.json: o aflăm de la factory.
  // Ținem minte și factory-ul pentru care a fost citită, ca după o schimbare de rețea să nu folosim una veche.
  const [nftState, setNftState] = useState({ factory: null, contract: null })
  const nft = factory && nftState.factory === factory ? nftState.contract : null

  useEffect(() => {
    if (!factory) return
    let cancelled = false
    factory
      .nft()
      .then((address) => !cancelled && setNftState({ factory, contract: nftContract(address, readProvider) }))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [factory, readProvider])

  return useMemo(
    () => ({
      factory,
      nft,
      campaignAt,
      blockTag: network.blockTag,
      deployBlock: deployment?.blockNumber ?? 0,
    }),
    [factory, nft, campaignAt, network, deployment],
  )
}
