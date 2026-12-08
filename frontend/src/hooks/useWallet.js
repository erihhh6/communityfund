import { useContext } from 'react'
import { WalletContext } from './walletContext'

/**
 * Wallet and network state, from <WalletProvider>:
 * account, balance, walletChainId, chainId (the network being read), network, deployment,
 * readProvider, wrongNetwork, connect(), switchNetwork(id), refreshBalance(), getSigner().
 */
export function useWallet() {
  const context = useContext(WalletContext)
  if (!context) throw new Error('useWallet must be used inside <WalletProvider>')
  return context
}
