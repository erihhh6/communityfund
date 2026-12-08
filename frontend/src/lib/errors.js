import { campaignInterface, factoryInterface, nftInterface, STATE_LABELS } from './contracts'

const INTERFACES = [campaignInterface, factoryInterface, nftInterface]

const stateLabel = (value) => STATE_LABELS[Number(value)]?.toLowerCase() ?? `starea ${value}`

// Custom errors from the contracts → user-facing messages.
const MESSAGES = {
  NotCreator: () => 'Doar creatorul campaniei poate retrage banii.',
  WrongState: ([expected, actual]) =>
    `Acțiunea e permisă doar când campania e ${stateLabel(expected)}, iar acum e ${stateLabel(actual)}.`,
  ZeroAmount: () => 'Suma trebuie să fie mai mare decât 0.',
  GoalNotReached: () => 'Ținta nu a fost atinsă încă.',
  AlreadyWithdrawn: () => 'Banii au fost deja retrași.',
  NothingToRefund: () => 'Nu ai nicio contribuție de recuperat.',
  TransferFailed: () => 'Transferul de ETH către destinatar a eșuat.',
  EmptyTitle: () => 'Titlul nu poate fi gol.',
  InvalidGoal: () => 'Ținta trebuie să fie mai mare decât 0.',
  InvalidDuration: () => 'Durata trebuie să fie între 1 minut și 90 de zile.',
  NotCampaign: () => 'Doar campaniile create prin factory pot emite NFT-uri.',
  ReentrancyGuardReentrantCall: () => 'Apel reentrant blocat de contract.',
}

// Revert data can sit at different levels, depending on how the error passed through ethers and MetaMask.
function findRevertData(err) {
  const candidates = [
    err?.data,
    err?.info?.error?.data,
    err?.info?.error?.data?.data,
    err?.error?.data,
    err?.error?.data?.data,
  ]
  return candidates.find((d) => typeof d === 'string' && d.startsWith('0x') && d.length >= 10)
}

function parseRevert(data) {
  for (const iface of INTERFACES) {
    try {
      const parsed = iface.parseError(data)
      if (parsed) return parsed
    } catch {
      // not an error from this contract; try the next one
    }
  }
  return null
}

export function isUserRejection(err) {
  return err?.code === 'ACTION_REJECTED' || err?.code === 4001 || err?.info?.error?.code === 4001
}

// Returns { kind: 'rejected' | 'revert' | 'error', name?, message }.
export function describeError(err) {
  if (isUserRejection(err)) return { kind: 'rejected', message: 'Ai respins tranzacția în MetaMask.' }

  const data = findRevertData(err)
  const parsed = data && parseRevert(data)
  if (parsed) {
    const message = MESSAGES[parsed.name]?.(parsed.args) ?? `Contractul a respins tranzacția: ${parsed.name}.`
    return { kind: 'revert', name: parsed.name, message }
  }

  if (err?.code === 'INSUFFICIENT_FUNDS') {
    return { kind: 'error', message: 'Fonduri insuficiente pentru sumă și gas.' }
  }
  if (err?.code === 'CALL_EXCEPTION') {
    return { kind: 'revert', message: err.reason ? `Revert: ${err.reason}` : 'Contractul a respins tranzacția.' }
  }
  if (err?.code === 'NETWORK_ERROR' || err?.code === 'SERVER_ERROR') {
    return { kind: 'error', message: 'Nu mă pot conecta la nodul blockchain. Rulează anvil?' }
  }
  return { kind: 'error', message: err?.shortMessage || err?.message || 'Eroare necunoscută.' }
}
