import { explorerLink } from '../config/networks'
import { useWallet } from '../hooks/useWallet'
import { shortAddress } from '../lib/format'

/** Adresă (sau hash de tranzacție) scurtată, cu link spre explorer pe rețelele care au unul. */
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
