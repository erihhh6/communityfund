import { Link, NavLink } from 'react-router-dom'
import { NETWORKS } from '../config/networks'
import { useEthPrice } from '../hooks/useEthPrice'
import { useWallet } from '../hooks/useWallet'
import { formatEth, shortAddress } from '../lib/format'
import NetworkBanner from './NetworkBanner'
import UsdValue from './UsdValue'

export default function Header() {
  const { hasWallet, account, balance, walletChainId, wrongNetwork, connect, connecting, walletError } = useWallet()
  const { price: ethPrice } = useEthPrice()
  const walletNetwork = NETWORKS[walletChainId]?.name ?? `Rețea ${walletChainId}`

  return (
    <header className="header">
      <div className="container header__inner">
        <Link to="/" className="brand">
          <span className="brand__logo" aria-hidden="true">◆</span>
          CrowdFund
        </Link>

        <nav className="nav">
          <NavLink to="/" end>
            Campanii
          </NavLink>
          <NavLink to="/create">Creează campanie</NavLink>
          <NavLink to="/round">Runda de matching</NavLink>
        </nav>

        <div className="wallet">
          {!hasWallet && (
            <a className="btn btn--secondary" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
              Instalează MetaMask
            </a>
          )}
          {hasWallet && !account && (
            <button type="button" className="btn btn--primary" onClick={connect} disabled={connecting}>
              {connecting ? 'Se conectează…' : 'Conectează portofelul'}
            </button>
          )}
          {account && (
            <>
              <span className="pill">{walletNetwork}</span>
              <span className="wallet__balance">
                {balance == null ? '…' : `${formatEth(balance)} ETH`}
                {/* On the wrong network the balance is from another chain: no conversion. */}
                {!wrongNetwork && balance != null && <UsdValue wei={balance} price={ethPrice} />}
              </span>
              <span className="pill pill--account mono" title={account}>
                {shortAddress(account)}
              </span>
            </>
          )}
        </div>
      </div>

      {walletError && (
        <div className="banner banner--error">
          <div className="container">{walletError}</div>
        </div>
      )}
      <NetworkBanner />
    </header>
  )
}
