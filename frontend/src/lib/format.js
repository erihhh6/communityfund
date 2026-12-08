import { formatEther, formatUnits, parseEther } from 'ethers'

// "0,5" or "0.5" → wei; null if the text is not a positive amount.
export function parseEth(text) {
  try {
    const wei = parseEther(String(text).trim().replace(',', '.'))
    return wei > 0n ? wei : null
  } catch {
    return null
  }
}

export function shortAddress(address) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : ''
}

export function formatEth(wei, maxDecimals = 4) {
  const value = Number(formatEther(wei ?? 0n))
  if (value > 0 && value < 10 ** -maxDecimals) return `<${(10 ** -maxDecimals).toLocaleString('ro-RO')}`
  return value.toLocaleString('ro-RO', { maximumFractionDigits: maxDecimals })
}

export function formatGwei(wei) {
  return Number(formatUnits(wei ?? 0n, 'gwei')).toLocaleString('ro-RO', { maximumFractionDigits: 3 })
}

// 1 donator, 2 donatori, 20 de donatori (in Romanian, "de" is used from 20 upwards)
export function pluralRo(count, one, many) {
  if (count === 1) return `1 ${one}`
  const rest = count % 100
  const de = count >= 20 && (rest === 0 || rest >= 20) ? 'de ' : ''
  return `${count} ${de}${many}`
}

// Basis points → percentage: 3000 → "30", 3333 → "33,33"
export function formatBps(bps) {
  return (bps / 100).toLocaleString('ro-RO', { maximumFractionDigits: 2 })
}

export function formatTimeLeft(seconds) {
  if (seconds <= 0) return 'Expirat'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  if (days > 0) return `${days}z ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${secs}s`
  return `${secs}s`
}

export function formatDate(timestampSeconds) {
  return new Date(Number(timestampSeconds) * 1000).toLocaleString('ro-RO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

const IPFS_GATEWAY = import.meta.env.VITE_IPFS_GATEWAY || 'https://ipfs.io'

// ipfs://<CID>[/path] → gateway URL; all other URLs are left unchanged.
export function resolveImage(uri) {
  if (!uri) return null
  if (uri.startsWith('ipfs://')) return `${IPFS_GATEWAY}/ipfs/${uri.slice('ipfs://'.length).replace(/^ipfs\//, '')}`
  return uri
}

// Links to milestone proofs: ipfs:// through the gateway, http(s):// as is; anything else is not a link.
export function resolveLink(uri) {
  const url = resolveImage(uri)
  return url && /^https?:\/\//i.test(url) ? url : null
}
