import { useContext } from 'react'
import { WalletContext } from './walletContext'

/**
 * Starea portofelului și a rețelei, din <WalletProvider>:
 * account, balance, walletChainId, chainId (rețeaua citită), network, deployment,
 * readProvider, wrongNetwork, connect(), switchNetwork(id), refreshBalance(), getSigner().
 */
export function useWallet() {
  const context = useContext(WalletContext)
  if (!context) throw new Error('useWallet trebuie folosit în interiorul <WalletProvider>')
  return context
}
