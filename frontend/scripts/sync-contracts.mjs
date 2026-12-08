// Copies the ABIs from contracts/out and the factory address from contracts/broadcast into src/config.
// Run after `forge build` (ABIs) and after every deployment (address): npm run sync
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getAddress } from 'ethers'

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const contractsDir = join(frontendDir, '..', 'contracts')
const configDir = join(frontendDir, 'src', 'config')

const CONTRACTS = ['Campaign', 'CampaignFactory', 'MatchingRound', 'SupporterNFT']

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
  console.log('  wrote', relative(frontendDir, path))
}

console.log('ABIs:')
for (const name of CONTRACTS) {
  const artifactPath = join(contractsDir, 'out', `${name}.sol`, `${name}.json`)
  if (!existsSync(artifactPath)) {
    console.error(`Missing ${relative(frontendDir, artifactPath)}. Run \`forge build\` in contracts/ first.`)
    process.exit(1)
  }
  writeJson(join(configDir, 'abi', `${name}.json`), readJson(artifactPath).abi)
}

console.log('Deployments:')
const broadcastDir = join(contractsDir, 'broadcast', 'Deploy.s.sol')
const chainIds = existsSync(broadcastDir) ? readdirSync(broadcastDir) : []
if (chainIds.length === 0) {
  console.warn('  no deployment found in contracts/broadcast/Deploy.s.sol/. Run Deploy.s.sol.')
}
for (const chainId of chainIds) {
  const runPath = join(broadcastDir, chainId, 'run-latest.json')
  if (!existsSync(runPath)) continue

  const run = readJson(runPath)
  const tx = run.transactions.find(
    (t) => t.contractName === 'CampaignFactory' && t.transactionType === 'CREATE',
  )
  if (!tx) {
    console.warn(`  ${chainId}: no CampaignFactory creation in run-latest.json`)
    continue
  }
  const receipt = run.receipts.find((r) => r.transactionHash === tx.hash)

  writeJson(join(configDir, 'deployments', `${chainId}.json`), {
    chainId: Number(chainId),
    factory: getAddress(tx.contractAddress),
    // deployment block: event queries (queryFilter) start from here
    blockNumber: receipt ? Number(receipt.blockNumber) : 0,
    // Foundry writes the timestamp in milliseconds
    deployedAt: new Date(run.timestamp).toISOString(),
  })
}
