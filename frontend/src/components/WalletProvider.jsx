import { BrowserProvider, JsonRpcProvider, getAddress } from 'ethers'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DEFAULT_CHAIN_ID, DEPLOYMENTS, NETWORKS, isSupportedChain } from '../config/networks'
import { WalletContext } from '../hooks/walletContext'
import { isUserRejection } from '../lib/errors'

const ethereum = window.ethereum
// Semnarea trece prin MetaMask. Cu rețeaua 'any', ethers acceptă schimbarea rețelei din
// MetaMask fără să arunce „network changed”.
const browserProvider = ethereum ? new BrowserProvider(ethereum, 'any') : null

// Pollerul de events din ethers 6 poate cere eth_getLogs cu fromBlock > toBlock când un bloc
// nou apare exact cât pornește un listener. Anvil respinge intervalul („invalid block range”),
// așa că îl tratăm ca „niciun log”.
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

  // Citim din rețeaua portofelului dacă are deploy; altfel din rețeaua implicită.
  const chainId = isSupportedChain(walletChainId) ? walletChainId : DEFAULT_CHAIN_ID
  const network = NETWORKS[chainId]
  const deployment = DEPLOYMENTS[chainId] ?? null
  const wrongNetwork = Boolean(account) && walletChainId !== chainId

  // Citirile și events merg direct la nodul rețelei: mai repede decât prin MetaMask
  // și funcționează și fără portofel conectat.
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

    // eth_accounts nu deschide MetaMask: vedem doar dacă site-ul era deja conectat.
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

  // Balance-ul ține minte pentru ce cont și rețea a fost citit, ca să nu afișăm unul vechi.
  // Pe rețeaua greșită arătăm balance-ul din rețeaua pe care e portofelul.
  const balanceKey = account ? `${account}@${wrongNetwork ? walletChainId : chainId}` : null
  const [balanceState, setBalanceState] = useState({ key: null, value: null })
  const balance = balanceState.key === balanceKey ? balanceState.value : null

  const fetchBalance = useCallback(async () => {
    const provider = wrongNetwork ? browserProvider : readProvider
    return { key: balanceKey, value: await provider.getBalance(account).catch(() => null) }
  }, [balanceKey, wrongNetwork, readProvider, account])

  // Apelat după fiecare tranzacție (useTransaction).
  const refreshBalance = useCallback(() => {
    if (balanceKey) fetchBalance().then(setBalanceState)
  }, [balanceKey, fetchBalance])

  // ...și la fiecare bloc nou.
  useEffect(() => {
    if (!balanceKey) return
    let ignore = false
    const update = () => fetchBalance().then((state) => !ignore && setBalanceState(state))
    update()
    readProvider.on('block', update)
    return () => {
      ignore = true
      readProvider.off('block', update)
    }
  }, [balanceKey, readProvider, fetchBalance])

  const connect = useCallback(async () => {
    if (!browserProvider) return
    setConnecting(true)
    setWalletError(null)
    try {
      // getSigner() cere eth_requestAccounts: MetaMask întreabă utilizatorul.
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
      // 4902: MetaMask nu cunoaște rețeaua. O adăugăm; adăugarea o și selectează.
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
