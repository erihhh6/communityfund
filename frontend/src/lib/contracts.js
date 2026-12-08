import { Contract, Interface } from 'ethers'
import campaignAbi from '../config/abi/Campaign.json'
import factoryAbi from '../config/abi/CampaignFactory.json'
import nftAbi from '../config/abi/SupporterNFT.json'

export const campaignInterface = new Interface(campaignAbi)
export const factoryInterface = new Interface(factoryAbi)
export const nftInterface = new Interface(nftAbi)

export function factoryContract(address, runner) {
  return new Contract(address, factoryAbi, runner)
}

export function campaignContract(address, runner) {
  return new Contract(address, campaignAbi, runner)
}

export function nftContract(address, runner) {
  return new Contract(address, nftAbi, runner)
}

// Same order as `enum State` in Campaign.sol
export const STATE = { Funding: 0, InProgress: 1, Completed: 2, Failed: 3, Cancelled: 4 }
export const STATE_LABELS = ['În finanțare', 'În derulare', 'Finalizată', 'Eșuată', 'Anulată']

// Same as CrowdfundMath.BPS and Campaign.MAX_MILESTONES
export const BPS = 10_000
export const MAX_MILESTONES = 5

// `getMilestones()` returns an array of ethers Results; we turn each one into a plain object.
export function toMilestone(milestone, index) {
  return {
    index,
    title: milestone.title,
    bps: Number(milestone.bps),
    proofURI: milestone.proofURI,
    voteEnd: Number(milestone.voteEnd),
    yesWeight: milestone.yesWeight,
    noWeight: milestone.noWeight,
    released: milestone.released,
  }
}

// `getSummary()` returns an ethers Result; we turn it into a plain object.
// `chainTime` is the timestamp of the block the data was read at: countdowns run on the chain's
// clock, which on anvil can be ahead of the computer's clock after evm_increaseTime.
export function toCampaign(address, summary, milestones, totalFunds, chainTime) {
  return {
    address,
    creator: summary.creator,
    title: summary.title,
    description: summary.description,
    imageURI: summary.imageURI,
    goal: summary.goal,
    // Goal in USD cents, as entered at creation; 0n if it was set in ETH. `goal` (wei) stays the one that counts.
    goalUsd: summary.goalUsd,
    raised: summary.raised,
    deadline: Number(summary.deadline),
    backersCount: Number(summary.backersCount),
    milestoneCount: Number(summary.milestoneCount),
    claimedCount: Number(summary.claimedCount),
    released: summary.released,
    nextDeadline: Number(summary.nextDeadline),
    state: Number(summary.state),
    totalFunds,
    milestones: milestones.map(toMilestone),
    chainTime,
    fetchedAt: Date.now(),
  }
}

export async function fetchCampaign(contract, blockTag = 'latest') {
  const [summary, milestones, totalFunds, block] = await Promise.all([
    contract.getSummary({ blockTag }),
    contract.getMilestones({ blockTag }),
    contract.totalFunds({ blockTag }),
    // The contract's runner is the read provider.
    contract.runner.provider.getBlock(blockTag),
  ])
  return toCampaign(await contract.getAddress(), summary, milestones, totalFunds, block.timestamp)
}

// Percentage raised, like the contract's `progressPercent()`, but without another RPC call.
export function progressPercent(campaign) {
  return campaign.goal > 0n ? Number((campaign.raised * 100n) / campaign.goal) : 0
}

// The chain's time now: the block time at the last read, plus the time elapsed since.
export function chainNow(campaign, now = Date.now()) {
  return campaign.chainTime + Math.floor((now - campaign.fetchedAt) / 1000)
}

// Seconds from the chain's current time until `timestamp`, 0 once it has passed.
export function secondsUntil(campaign, timestamp, now = Date.now()) {
  return Math.max(0, timestamp - chainNow(campaign, now))
}

// The milestone being worked on (the next tranche to claim); undefined once all are paid.
export function currentMilestone(campaign) {
  return campaign.milestones[campaign.claimedCount]
}

/**
 * What the campaign is waiting for, as of the last read:
 *   funding: donations are open until `nextDeadline`;
 *   voting:  the backers vote on the current milestone until `nextDeadline`;
 *   action:  the creator must act before `nextDeadline`, or the campaign is cancelled;
 *   closed:  Completed, Failed or Cancelled.
 */
export function campaignPhase(campaign) {
  if (campaign.state === STATE.Funding) return 'funding'
  if (campaign.state !== STATE.InProgress) return 'closed'
  const current = currentMilestone(campaign)
  return current.voteEnd !== 0 && current.voteEnd === campaign.nextDeadline ? 'voting' : 'action'
}

/** Status of milestone `index`: paid | voting | approved | rejected | pending. */
export function milestoneStatus(campaign, index) {
  const milestone = campaign.milestones[index]
  if (index < campaign.claimedCount) return 'paid'
  if (index > campaign.claimedCount || milestone.voteEnd === 0) return 'pending'
  if (campaignPhase(campaign) === 'voting') return 'voting'
  // Optimistic rule: rejected only if "no" outweighs "yes"; no votes or a tie means approved.
  return milestone.noWeight > milestone.yesWeight ? 'rejected' : 'approved'
}

// Cumulative amount owed up to and including milestone `index` (the last one takes the rest).
function cumulativeShare(campaign, index) {
  if (index < 0) return 0n
  if (index === campaign.milestones.length - 1) return campaign.totalFunds
  const bps = campaign.milestones.slice(0, index + 1).reduce((sum, m) => sum + BigInt(m.bps), 0n)
  return (campaign.totalFunds * bps) / BigInt(BPS)
}

/**
 * The tranche of milestone `index`: the amount actually released once paid; otherwise the amount it
 * would release with the current total funds, computed like `_trancheAmount` in Campaign.sol.
 */
export function trancheAmount(campaign, index) {
  if (index < campaign.claimedCount) return campaign.milestones[index].released
  const alreadyCounted = index === campaign.claimedCount ? campaign.released : cumulativeShare(campaign, index - 1)
  return cumulativeShare(campaign, index) - alreadyCounted
}

export function sameAddress(a, b) {
  return Boolean(a && b) && a.toLowerCase() === b.toLowerCase()
}
