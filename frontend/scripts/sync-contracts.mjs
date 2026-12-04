// Copiază ABI-urile din contracts/out și adresa factory-ului din contracts/broadcast în src/config.
// Rulează după `forge build` (ABI) și după fiecare deploy (adresă): npm run sync
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getAddress } from 'ethers'

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const contractsDir = join(frontendDir, '..', 'contracts')
const configDir = join(frontendDir, 'src', 'config')

const CONTRACTS = ['Campaign', 'CampaignFactory', 'SupporterNFT']

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
  console.log('  scris', relative(frontendDir, path))
}

console.log('ABI-uri:')
for (const name of CONTRACTS) {
  const artifactPath = join(contractsDir, 'out', `${name}.sol`, `${name}.json`)
  if (!existsSync(artifactPath)) {
    console.error(`Lipsește ${relative(frontendDir, artifactPath)}. Rulează întâi \`forge build\` în contracts/.`)
    process.exit(1)
  }
  writeJson(join(configDir, 'abi', `${name}.json`), readJson(artifactPath).abi)
}

console.log('Deploy-uri:')
const broadcastDir = join(contractsDir, 'broadcast', 'Deploy.s.sol')
const chainIds = existsSync(broadcastDir) ? readdirSync(broadcastDir) : []
if (chainIds.length === 0) {
  console.warn('  niciun deploy găsit în contracts/broadcast/Deploy.s.sol/. Rulează Deploy.s.sol.')
}
for (const chainId of chainIds) {
  const runPath = join(broadcastDir, chainId, 'run-latest.json')
  if (!existsSync(runPath)) continue

  const run = readJson(runPath)
  const tx = run.transactions.find(
    (t) => t.contractName === 'CampaignFactory' && t.transactionType === 'CREATE',
  )
  if (!tx) {
    console.warn(`  ${chainId}: nu există o creare de CampaignFactory în run-latest.json`)
    continue
  }
  const receipt = run.receipts.find((r) => r.transactionHash === tx.hash)

  writeJson(join(configDir, 'deployments', `${chainId}.json`), {
    chainId: Number(chainId),
    factory: getAddress(tx.contractAddress),
    // blocul de deploy: de aici încep căutările de events (queryFilter)
    blockNumber: receipt ? Number(receipt.blockNumber) : 0,
    // Foundry scrie timestamp-ul în milisecunde
    deployedAt: new Date(run.timestamp).toISOString(),
  })
}
