import { Contract, Interface, ZeroAddress } from 'ethers'
import campaignAbi from '../config/abi/Campaign.json'
import factoryAbi from '../config/abi/CampaignFactory.json'
import roundAbi from '../config/abi/MatchingRound.json'
import nftAbi from '../config/abi/SupporterNFT.json'

export const campaignInterface = new Interface(campaignAbi)
export const factoryInterface = new Interface(factoryAbi)
export const roundInterface = new Interface(roundAbi)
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

export function roundContract(address, runner) {
  return new Contract(address, roundAbi, runner)
}

// Same order as `enum State` in Campaign.sol
export const STATE = { Funding: 0, InProgress: 1, Completed: 2, Failed: 3, Cancelled: 4 }
export const STATE_LABELS = ['În finanțare', 'În derulare', 'Finalizată', 'Eșuată', 'Anulată']

// Same as CrowdfundMath.BPS and Campaign.MAX_MILESTONES
export const BPS = 10_000
export const MAX_MILESTONES = 5

// Same limits as MIN_DURATION / MAX_DURATION in CampaignFactory.sol (campaigns and matching rounds)
export const MIN_DURATION = 60
export const MAX_DURATION = 90 * 86400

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
    // Matching received from the quadratic funding round; part of `totalFunds`.
    matching: summary.matching,
    deadline: Number(summary.deadline),
    backersCount: Number(summary.backersCount),
    milestoneCount: Number(summary.milestoneCount),
    claimedCount: Number(summary.claimedCount),
    released: summary.released,
    nextDeadline: Number(summary.nextDeadline),
    state: Number(summary.state),
    // The matching round the campaign takes part in; null if none.
    round: summary.round === ZeroAddress ? null : summary.round,
    // raised + matching: the tranches are computed from it, like in Campaign.sol.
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

/** The tranches as parts of one bar (TrancheBar): share and status; `closed` ones will never be paid. */
export function trancheParts(campaign) {
  const closed = campaign.state === STATE.Failed || campaign.state === STATE.Cancelled
  return campaign.milestones.map((milestone, i) => {
    const status = milestoneStatus(campaign, i)
    return { bps: milestone.bps, status: closed && status !== 'paid' && status !== 'rejected' ? 'closed' : status }
  })
}

export function sameAddress(a, b) {
  return Boolean(a && b) && a.toLowerCase() === b.toLowerCase()
}

// ------------------------------------------------------------------ quadratic funding round

// Every MatchingRound event changes the pool, the scores, the claims or the round's balance.
const ROUND_EVENTS = ['Funded', 'ProjectRegistered', 'ContributionRecorded', 'MatchingClaimed', 'MatchingReturned', 'LeftoverReclaimed']
export const ROUND_EVENT_TOPICS = ROUND_EVENTS.map((name) => roundInterface.getEvent(name).topicHash)

/**
 * A MatchingRound: pool, scores, time limits and the registered campaigns (addresses only).
 * `chainTime` / `fetchedAt` work like a campaign's, so the same countdowns can be used.
 */
export async function fetchRound(contract, blockTag = 'latest') {
  const [pool, totalScore, startTime, endTime, claimDeadline, owner, projects, balance, block] = await Promise.all([
    contract.pool({ blockTag }),
    contract.totalScore({ blockTag }),
    contract.startTime({ blockTag }),
    contract.endTime({ blockTag }),
    contract.claimDeadline({ blockTag }),
    contract.owner({ blockTag }),
    contract.getProjects({ blockTag }),
    contract.runner.provider.getBalance(contract.target, blockTag),
    contract.runner.provider.getBlock(blockTag),
  ])
  return {
    address: contract.target,
    pool,
    totalScore,
    startTime: Number(startTime),
    endTime: Number(endTime),
    claimDeadline: Number(claimDeadline),
    owner,
    projects: [...projects],
    // ETH still held by the round: unclaimed matching plus matching returned by cancelled campaigns.
    balance,
    chainTime: block.timestamp,
    fetchedAt: Date.now(),
  }
}

/** A campaign's entry in a round: its score, whether it claimed, and its share of the pool (matchingOf). */
export async function fetchRoundProject(round, address, blockTag = 'latest') {
  const [project, matching] = await Promise.all([
    round.projects(address, { blockTag }),
    round.matchingOf(address, { blockTag }),
  ])
  return { claimed: project.claimed, score: project.score, sumContrib: project.sumContrib, matching }
}

/**
 * Where the round is, on the chain's clock (ticking locally since the last read):
 *   open:     accepts contributions and sponsorships until `endTime`;
 *   claiming: ended; eligible campaigns can claim their matching until `claimDeadline`;
 *   closed:   the claim period is over; the owner can reclaim what is left.
 */
export function roundPhase(round, now = Date.now()) {
  const time = chainNow(round, now)
  if (time < round.endTime) return 'open'
  if (time <= round.claimDeadline) return 'claiming'
  return 'closed'
}

/** The time limit the round is counting down to in `phase`; 0 when there is none. */
export function roundDeadline(round, phase) {
  if (phase === 'open') return round.endTime
  if (phase === 'claiming') return round.claimDeadline
  return 0
}

/** Same rule as `claimMatching`: goal reached and not cancelled. */
export function matchingEligible(campaign) {
  return campaign.raised >= campaign.goal && campaign.state !== STATE.Cancelled
}

/**
 * A campaign's matching status in a round: claimed | eligible | funding | ineligible.
 *   funding:    the goal is not reached yet, but can still be, before the claim period ends;
 *   ineligible: failed, cancelled, or the claim period ended without a claim.
 */
export function matchingStatus(campaign, project, phase) {
  if (project.claimed) return 'claimed'
  if (phase === 'closed' || campaign.state === STATE.Failed || campaign.state === STATE.Cancelled) return 'ineligible'
  return matchingEligible(campaign) ? 'eligible' : 'funding'
}

export const MATCHING_STATUS_LABELS = {
  claimed: 'revendicat',
  eligible: 'eligibil',
  funding: 'în finanțare',
  ineligible: 'neeligibil',
}

/** Whether `claimMatching(campaign)` would go through now. */
export function canClaimMatching(campaign, project, phase) {
  return phase === 'claiming' && matchingStatus(campaign, project, phase) === 'eligible' && project.matching > 0n
}

/** What `returnMatching()` sends back to the round after a cancellation: matching × (total − released) / total. */
export function matchingToReturn(campaign) {
  if (campaign.totalFunds === 0n) return 0n
  return (campaign.matching * (campaign.totalFunds - campaign.released)) / campaign.totalFunds
}

// score / totalScore as a percentage with 2 decimals (a number), 0 when nobody scored yet.
export function poolSharePercent(score, totalScore) {
  return totalScore > 0n ? Number((score * 10_000n) / totalScore) / 100 : 0
}
