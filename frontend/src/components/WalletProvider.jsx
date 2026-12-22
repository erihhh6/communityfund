import { BrowserProvider, JsonRpcProvider, getAddress } from 'ethers'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DEFAULT_CHAIN_ID, DEPLOYMENTS, NETWORKS, isSupportedChain } from '../config/networks'
import { WalletContext } from '../hooks/walletContext'
import { isUserRejection } from '../lib/errors'
import { subscribe } from '../lib/subscribe'

const ethereum = window.ethereum
// Signing goes through MetaMask. With network 'any', ethers accepts network switches in
// MetaMask without throwing "network changed".
const browserProvider = ethereum ? new BrowserProvider(ethereum, 'any') : null

// The ethers 6 event poller can request eth_getLogs with fromBlock > toBlock when a new block
// arrives just as a listener starts. Anvil rejects the range ("invalid block range"),
// so we treat it as "no logs".
class ReadProvider extends JsonRpcProvider {
  async getLogs(filter) {
    const { fromBlock, toBlock } = filter
    if (typeof fromBlock === 'number' && typeof toBlock === 'number' && fromBlock > toBlock) return []
    return super.getLogs(filter)
  }
}

function firstAccount(accounts) {
  return accounts?.[0] ? getAddress(accounts[0]) : null
}

export default function WalletProvider({ children }) {
  const [account, setAccount] = useState(null)
  const [walletChainId, setWalletChainId] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [walletError, setWalletError] = useState(null)

  // Read from the wallet's network if it has a deployment; otherwise from the default network.
  const chainId = isSupportedChain(walletChainId) ? walletChainId : DEFAULT_CHAIN_ID
  const network = NETWORKS[chainId]
  const deployment = DEPLOYMENTS[chainId] ?? null
  const wrongNetwork = Boolean(account) && walletChainId !== chainId

  // Reads and events go straight to the network node: faster than through MetaMask
  // and they also work without a connected wallet.
  const readProvider = useMemo(
    () =>
      new ReadProvider(network.rpcUrl, chainId, {
        staticNetwork: true,
        polling: true,
        pollingInterval: network.pollingInterval,
      }),
    [network, chainId],
  )

  useEffect(() => {
    if (!ethereum) return

    // eth_accounts does not open MetaMask: it only tells us whether the site was already connected.
    ethereum.request({ method: 'eth_accounts' }).then((accounts) => setAccount(firstAccount(accounts))).catch(() => {})
    ethereum.request({ method: 'eth_chainId' }).then((hex) => setWalletChainId(Number(hex))).catch(() => {})

    const onAccountsChanged = (accounts) => setAccount(firstAccount(accounts))
    const onChainChanged = (hex) => setWalletChainId(Number(hex))
    ethereum.on('accountsChanged', onAccountsChanged)
    ethereum.on('chainChanged', onChainChanged)
    return () => {
      ethereum.removeListener('accountsChanged', onAccountsChanged)
      ethereum.removeListener('chainChanged', onChainChanged)
    }
  }, [])

  // The balance remembers which account and network it was read for, so we never show a stale one.
  // On the wrong network we show the balance on the wallet's network.
  const balanceKey = account ? `${account}@${wrongNetwork ? walletChainId : chainId}` : null
  const [balanceState, setBalanceState] = useState({ key: null, value: null })
  const balance = balanceState.key === balanceKey ? balanceState.value : null

  const fetchBalance = useCallback(async () => {
    const provider = wrongNetwork ? browserProvider : readProvider
    return { key: balanceKey, value: await provider.getBalance(account).catch(() => null) }
  }, [balanceKey, wrongNetwork, readProvider, account])

  // Called after every transaction (useTransaction).
  const refreshBalance = useCallback(() => {
    if (balanceKey) fetchBalance().then(setBalanceState)
  }, [balanceKey, fetchBalance])

  // ...and on every new block.
  useEffect(() => {
    if (!balanceKey) return
    let ignore = false
    const update = () => fetchBalance().then((state) => !ignore && setBalanceState(state))
    update()
    const stop = subscribe(readProvider, 'block', update)
    return () => {
      ignore = true
      stop()
    }
  }, [balanceKey, readProvider, fetchBalance])

  const connect = useCallback(async () => {
    if (!browserProvider) return
    setConnecting(true)
    setWalletError(null)
    try {
      // getSigner() calls eth_requestAccounts: MetaMask prompts the user.
      const signer = await browserProvider.getSigner()
      setAccount(getAddress(signer.address))
    } catch (err) {
      setWalletError(isUserRejection(err) ? 'Ai refuzat conectarea portofelului.' : err.shortMessage || err.message)
    } finally {
      setConnecting(false)
    }
  }, [])

  const switchNetwork = useCallback(async (targetChainId) => {
    const target = NETWORKS[targetChainId]
    setWalletError(null)
    try {
      await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: target.hexChainId }] })
    } catch (err) {
      if (isUserRejection(err)) return
      // 4902: MetaMask does not know the network. We add it; adding it also selects it.
      if (err.code !== 4902 && err.data?.originalError?.code !== 4902) {
        setWalletError(err.message)
        return
      }
      try {
        await ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: target.hexChainId,
              chainName: target.name,
              rpcUrls: [target.rpcUrl],
              nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
              ...(target.explorer && { blockExplorerUrls: [target.explorer] }),
            },
          ],
        })
      } catch (addErr) {
        if (!isUserRejection(addErr)) setWalletError(addErr.message)
      }
    }
  }, [])

  const getSigner = useCallback(() => browserProvider.getSigner(), [])

  const value = useMemo(
    () => ({
      hasWallet: Boolean(ethereum),
      account,
      balance,
      walletChainId,
      chainId,
      network,
      deployment,
      wrongNetwork,
      readProvider,
      connecting,
      walletError,
      connect,
      switchNetwork,
      refreshBalance,
      getSigner,
    }),
    [account, balance, walletChainId, chainId, network, deployment, wrongNetwork, readProvider, connecting, walletError, connect, switchNetwork, refreshBalance, getSigner],
  )

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}
