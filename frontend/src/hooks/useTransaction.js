import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { describeError } from '../lib/errors'
import { useWallet } from './useWallet'

// gasLimit = estimate × 1.2: margin for differences between the estimate and actual execution
const GAS_MARGIN_PERCENT = 120n
const ESTIMATE_DEBOUNCE_MS = 400

// Arguments can be nested (e.g. the milestones array of createCampaign) and can hold bigints.
const serializeArgs = (args) => JSON.stringify(args, (_, value) => (typeof value === 'bigint' ? value.toString() : value))

function requestKey(request) {
  if (!request) return null
  const target = request.contract ? request.contract.target : request.to
  return [target, request.method ?? 'transfer', serializeArgs(request.args ?? []), String(request.value ?? '')].join('|')
}

// Function call → { to, data, value? }; plain transfer → { to, value }.
async function buildTx(request) {
  if (!request.contract) return { to: request.to, value: request.value }
  const overrides = request.value != null ? { value: request.value } : {}
  return request.contract[request.method].populateTransaction(...(request.args ?? []), overrides)
}

/**
 * The shared flow for all transactions: estimate → send → confirm → states → errors.
 *
 * `request` describes the transaction and changes along with the form:
 *   - function call: { contract, method, args?, value? }
 *   - plain ETH transfer: { to, value }
 *   - null when the form is invalid (nothing is estimated)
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

  // eth_estimateGas with an explicit blockTag: ethers does not send it, and on anvil it matters (see networks.js).
  const estimateGas = useCallback(
    async (tx) => {
      const rpcTx = readProvider.getRpcTransaction({ ...tx, from: account })
      return BigInt(await readProvider.send('eth_estimateGas', [rpcTx, network.blockTag]))
    },
    [readProvider, account, network],
  )

  // ---- Gas analysis, shown before confirmation ----
  // The estimate remembers the request it was made for. While a new one is being computed,
  // we show the old one, marked as stale.
  const estimateKey = ready ? `${requestKey(request)}#${account}#${round}` : null
  const [estimateState, setEstimateState] = useState({ key: null, estimate: null, error: null })
  const fresh = estimateState.key === estimateKey
  const estimate = estimateKey ? estimateState.estimate : null
  const estimateError = fresh ? estimateState.error : null
  const estimating = Boolean(estimateKey) && !fresh

  // Effect Event: reads the latest `request` without restarting the effect on every render.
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
    // debounce: do not estimate on every keystroke
    const timer = setTimeout(() => runEstimate(estimateKey, () => cancelled), ESTIMATE_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [estimateKey])

  // ---- Sending ----
  const send = useCallback(async () => {
    if (!ready) return null
    setError(null)
    setHash(null)
    setReceipt(null)

    try {
      // Fresh estimate right before sending: if the transaction would revert,
      // we stop it here and the user does not pay gas for nothing.
      setStatus('estimating')
      const tx = await buildTx(request)
      const gas = await estimateGas(tx)

      setStatus('signing')
      const signer = await getSigner()
      const response = await signer.sendTransaction({ ...tx, gasLimit: (gas * GAS_MARGIN_PERCENT) / 100n })

      setHash(response.hash)
      setStatus('pending')
      // Wait via the read provider: MetaMask checks for new blocks less often.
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
