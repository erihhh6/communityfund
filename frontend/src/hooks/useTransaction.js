import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { describeError } from '../lib/errors'
import { useWallet } from './useWallet'

// gasLimit = estimare × 1.2: marjă pentru diferențele dintre estimare și execuția reală
const GAS_MARGIN_PERCENT = 120n
const ESTIMATE_DEBOUNCE_MS = 400

function requestKey(request) {
  if (!request) return null
  const target = request.contract ? request.contract.target : request.to
  return [target, request.method ?? 'transfer', ...(request.args ?? []).map(String), String(request.value ?? '')].join('|')
}

// Apel de funcție → { to, data, value? }; transfer simplu → { to, value }.
async function buildTx(request) {
  if (!request.contract) return { to: request.to, value: request.value }
  const overrides = request.value != null ? { value: request.value } : {}
  return request.contract[request.method].populateTransaction(...(request.args ?? []), overrides)
}

/**
 * Fluxul comun al tuturor tranzacțiilor: estimare → trimitere → confirmare → stări → erori.
 *
 * `request` descrie tranzacția și se schimbă odată cu formularul:
 *   - apel de funcție: { contract, method, args?, value? }
 *   - transfer simplu de ETH: { to, value }
 *   - null când formularul nu e valid (nu se estimează nimic)
 *
 * status: idle → estimating → signing → pending → confirmed | failed | rejected
 */
export function useTransaction(request, { onConfirmed } = {}) {
  const { account, wrongNetwork, readProvider, network, getSigner, refreshBalance } = useWallet()

  const [status, setStatus] = useState('idle')
  const [hash, setHash] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [error, setError] = useState(null)
  const [round, setRound] = useState(0)

  const ready = Boolean(request && account && !wrongNetwork)

  // eth_estimateGas cu blockTag explicit: ethers nu-l trimite, iar pe anvil contează (vezi networks.js).
  const estimateGas = useCallback(
    async (tx) => {
      const rpcTx = readProvider.getRpcTransaction({ ...tx, from: account })
      return BigInt(await readProvider.send('eth_estimateGas', [rpcTx, network.blockTag]))
    },
    [readProvider, account, network],
  )

  // ---- Analiza gas-ului, afișată înainte de confirmare ----
  // Estimarea ține minte cererea pentru care a fost făcută. Cât timp se calculează una nouă,
  // o afișăm pe cea veche, marcată ca neactualizată.
  const estimateKey = ready ? `${requestKey(request)}#${account}#${round}` : null
  const [estimateState, setEstimateState] = useState({ key: null, estimate: null, error: null })
  const fresh = estimateState.key === estimateKey
  const estimate = estimateKey ? estimateState.estimate : null
  const estimateError = fresh ? estimateState.error : null
  const estimating = Boolean(estimateKey) && !fresh

  // Effect Event: citește ultima versiune a `request` fără să repornească efectul la fiecare randare.
  const runEstimate = useEffectEvent(async (key, isCancelled) => {
    try {
      const tx = await buildTx(request)
      const [gas, feeData] = await Promise.all([estimateGas(tx), readProvider.getFeeData()])
      const gasLimit = (gas * GAS_MARGIN_PERCENT) / 100n
      const gasPrice = feeData.gasPrice ?? 0n
      const maxFeePerGas = feeData.maxFeePerGas ?? gasPrice
      const result = { gas, gasLimit, gasPrice, maxFeePerGas, cost: gas * gasPrice, maxCost: gasLimit * maxFeePerGas }
      if (!isCancelled()) setEstimateState({ key, estimate: result, error: null })
    } catch (err) {
      if (!isCancelled()) setEstimateState({ key, estimate: null, error: describeError(err) })
    }
  })

  useEffect(() => {
    if (!estimateKey) return
    let cancelled = false
    // debounce: nu estimăm la fiecare tastă
    const timer = setTimeout(() => runEstimate(estimateKey, () => cancelled), ESTIMATE_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [estimateKey])

  // ---- Trimiterea ----
  const send = useCallback(async () => {
    if (!ready) return null
    setError(null)
    setHash(null)
    setReceipt(null)

    try {
      // Estimare proaspătă chiar înainte de trimitere: dacă tranzacția ar da revert,
      // o oprim aici și utilizatorul nu plătește gas degeaba.
      setStatus('estimating')
      const tx = await buildTx(request)
      const gas = await estimateGas(tx)

      setStatus('signing')
      const signer = await getSigner()
      const response = await signer.sendTransaction({ ...tx, gasLimit: (gas * GAS_MARGIN_PERCENT) / 100n })

      setHash(response.hash)
      setStatus('pending')
      // Așteptăm prin provider-ul de citire: MetaMask verifică blocurile noi mai rar.
      const mined = await readProvider.waitForTransaction(response.hash)
      setReceipt(mined)

      if (mined.status !== 1) {
        setError({ kind: 'revert', message: 'Tranzacția a fost inclusă într-un bloc, dar a eșuat (revert).' })
        setStatus('failed')
        return null
      }

      setStatus('confirmed')
      await onConfirmed?.(mined)
      return mined
    } catch (err) {
      const described = describeError(err)
      setError(described)
      setStatus(described.kind === 'rejected' ? 'rejected' : 'failed')
      return null
    } finally {
      refreshBalance()
      setRound((r) => r + 1)
    }
  }, [ready, request, estimateGas, getSigner, readProvider, onConfirmed, refreshBalance])

  const reset = useCallback(() => {
    setStatus('idle')
    setHash(null)
    setReceipt(null)
    setError(null)
  }, [])

  const busy = status === 'estimating' || status === 'signing' || status === 'pending'

  return { status, hash, receipt, error, estimate, estimateError, estimating, busy, ready, send, reset }
}
