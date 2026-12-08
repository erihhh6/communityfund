import { useCallback, useEffect, useMemo, useState } from 'react'
import { campaignContract, factoryContract, nftContract, roundContract } from '../lib/contracts'
import { useWallet } from './useWallet'

/** Contract instances for the current network, bound to the read provider. */
export function useContracts() {
  const { readProvider, deployment, network } = useWallet()

  const factory = useMemo(
    () => (deployment ? factoryContract(deployment.factory, readProvider) : null),
    [deployment, readProvider],
  )

  const campaignAt = useCallback((address) => campaignContract(address, readProvider), [readProvider])
  const roundAt = useCallback((address) => roundContract(address, readProvider), [readProvider])

  // The NFT address is not in deployments/*.json: we get it from the factory.
  // We also remember which factory it was read for, so a stale one is never used after a network switch.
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
      roundAt,
      blockTag: network.blockTag,
      deployBlock: deployment?.blockNumber ?? 0,
    }),
    [factory, nft, campaignAt, roundAt, network, deployment],
  )
}
