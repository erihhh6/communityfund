import { campaignInterface, factoryInterface, nftInterface, STATE_LABELS } from './contracts'
import { formatDate } from './format'

// Campaign first: `InvalidMilestones` comes from the Campaign constructor, inside `factory.createCampaign`.
const INTERFACES = [campaignInterface, factoryInterface, nftInterface]

const stateLabel = (value) => STATE_LABELS[Number(value)]?.toLowerCase() ?? `starea ${value}`

// Custom errors from the contracts → user-facing messages.
const MESSAGES = {
  NotCreator: () => 'Doar creatorul campaniei poate face această acțiune.',
  WrongState: ([expected, actual]) =>
    `Acțiunea e permisă doar când campania e ${stateLabel(expected)}, iar acum e ${stateLabel(actual)}.`,
  NotRefundable: ([actual]) =>
    `Banii se pot recupera doar dacă campania e eșuată sau anulată, iar acum e ${stateLabel(actual)}.`,
  InvalidMilestones: () =>
    'Etapele nu sunt valide: între 1 și 5 etape, fiecare cu titlu și procent mai mare decât 0, iar procentele trebuie să însumeze exact 100%.',
  ZeroAmount: () => 'Suma trebuie să fie mai mare decât 0.',
  GoalNotReached: () => 'Ținta nu a fost atinsă încă.',
  PreviousMilestoneNotClaimed: () => 'Mai întâi trebuie retras avansul (tranșa primei etape).',
  VoteAlreadyRequested: () => 'Votul pentru această etapă a fost deja cerut.',
  VoteNotRequested: () => 'Votul pentru această etapă nu a fost cerut încă.',
  VoteStillOpen: () => 'Votul pentru această etapă e încă deschis. Tranșa se poate retrage după ce se încheie.',
  NoVoteOpen: () => 'Nu există niciun vot deschis acum.',
  EmptyProof: () => 'Adaugă link-ul către dovadă (de exemplu ipfs://<CID>).',
  NotBacker: () => 'Doar donatorii campaniei pot vota.',
  AlreadyVoted: () => 'Ai votat deja pentru această etapă.',
  NothingToRefund: () => 'Nu ai nimic de recuperat din această campanie.',
  TransferFailed: () => 'Transferul de ETH către destinatar a eșuat.',
  EmptyTitle: () => 'Titlul nu poate fi gol.',
  InvalidGoal: () => 'Ținta trebuie să fie mai mare decât 0.',
  InvalidDuration: () => 'Durata trebuie să fie între 1 minut și 90 de zile.',
  InvalidPeriod: () => 'Perioada de vot și termenul pentru etape trebuie să fie mai mari decât 0.',
  InvalidPriceFeed: () => 'Adresa oracolului de preț ETH/USD (Chainlink) nu e validă.',
  InvalidPrice: () => 'Oracolul Chainlink a returnat un preț ETH/USD invalid. Ținta în USD nu poate fi convertită acum.',
  StalePrice: ([updatedAt]) =>
    `Prețul ETH/USD de la oracol e prea vechi${updatedAt > 0n ? ` (ultima actualizare: ${formatDate(updatedAt)})` : ''}. Ținta în USD nu poate fi convertită acum; încearcă mai târziu sau dă ținta în ETH.`,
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
