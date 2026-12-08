import { explorerLink } from '../config/networks'
import { useWallet } from '../hooks/useWallet'
import { shortAddress } from '../lib/format'

/** Shortened address (or transaction hash), linked to the block explorer on networks that have one. */
export default function Address({ value, type = 'address' }) {
  const { chainId } = useWallet()
  const href = explorerLink(chainId, type, value)
  const text = shortAddress(value)

  if (!href) {
    return (
      <span className="mono" title={value}>
        {text}
      </span>
    )
  }
  return (
    <a className="mono" href={href} target="_blank" rel="noreferrer" title={value}>
      {text}
    </a>
  )
}
