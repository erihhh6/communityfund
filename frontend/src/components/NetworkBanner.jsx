import { NETWORKS, isSupportedChain } from '../config/networks'
import { useWallet } from '../hooks/useWallet'

const SUPPORTED = Object.values(NETWORKS).filter((network) => isSupportedChain(network.chainId))

/** Avertismente de rețea: lipsește deploy-ul sau portofelul e pe altă rețea decât aplicația. */
export default function NetworkBanner() {
  const { network, deployment, wrongNetwork, walletChainId, switchNetwork } = useWallet()

  if (!deployment) {
    return (
      <div className="banner banner--warning">
        <div className="container">
          Nu există niciun deploy pentru {network.name}. Rulează <code>Deploy.s.sol</code>, apoi{' '}
          <code>npm run sync</code> în <code>frontend/</code>.
        </div>
      </div>
    )
  }

  if (!wrongNetwork) return null

  const walletNetwork = NETWORKS[walletChainId]?.name ?? `rețeaua ${walletChainId}`
  return (
    <div className="banner banner--warning">
      <div className="container banner__content">
        <span>
          Portofelul e pe <strong>{walletNetwork}</strong>, iar aplicația folosește <strong>{network.name}</strong>.
          Tranzacțiile sunt oprite până schimbi rețeaua.
        </span>
        <span className="banner__actions">
          {SUPPORTED.map((target) => (
            <button key={target.chainId} type="button" className="btn btn--small" onClick={() => switchNetwork(target.chainId)}>
              Schimbă pe {target.name}
            </button>
          ))}
        </span>
      </div>
    </div>
  )
}
