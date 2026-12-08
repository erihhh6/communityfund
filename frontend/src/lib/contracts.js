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
export const STATE = { Active: 0, Successful: 1, Failed: 2 }
export const STATE_LABELS = ['Activă', 'Reușită', 'Eșuată']

// `getSummary()` returns an ethers Result; we turn it into a plain object.
export function toCampaign(address, summary, timeLeft) {
  return {
    address,
    creator: summary.creator,
    title: summary.title,
    description: summary.description,
    imageURI: summary.imageURI,
    goal: summary.goal,
    raised: summary.raised,
    deadline: Number(summary.deadline),
    backersCount: Number(summary.backersCount),
    withdrawn: summary.withdrawn,
    state: Number(summary.state),
    // `timeLeft()` from the contract, measured on the chain's clock (matters on anvil after evm_increaseTime)
    timeLeft: Number(timeLeft),
    fetchedAt: Date.now(),
  }
}

export async function fetchCampaign(contract, blockTag = 'latest') {
  const [summary, timeLeft] = await Promise.all([
    contract.getSummary({ blockTag }),
    contract.timeLeft({ blockTag }),
  ])
  return toCampaign(await contract.getAddress(), summary, timeLeft)
}

// Percentage raised, like the contract's `progressPercent()`, but without another RPC call.
export function progressPercent(campaign) {
  return campaign.goal > 0n ? Number((campaign.raised * 100n) / campaign.goal) : 0
}

// Starts from `timeLeft()` read from the contract and subtracts the time elapsed since the read.
export function secondsLeft(campaign, now = Date.now()) {
  return Math.max(0, campaign.timeLeft - Math.floor((now - campaign.fetchedAt) / 1000))
}

export function sameAddress(a, b) {
  return Boolean(a && b) && a.toLowerCase() === b.toLowerCase()
}
