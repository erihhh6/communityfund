// Supported networks. A network is usable only if deployments/<chainId>.json also exists (npm run sync).
export const NETWORKS = {
  31337: {
    chainId: 31337,
    hexChainId: '0x7a69',
    name: 'Anvil (local)',
    rpcUrl: import.meta.env.VITE_ANVIL_RPC_URL || 'http://127.0.0.1:8545',
    explorer: null,
    // anvil mines a block on every transaction, so it is worth polling often
    pollingInterval: 1000,
    // On anvil, no transactions means no new blocks, and `latest` keeps the time of the last block:
    // an expired campaign would still look active and the refund estimate would revert.
    // `pending` uses the current time, just like the block the transaction will land in.
    blockTag: 'pending',
  },
  11155111: {
    chainId: 11155111,
    hexChainId: '0xaa36a7',
    name: 'Sepolia',
    rpcUrl: import.meta.env.VITE_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
    explorer: 'https://sepolia.etherscan.io',
    pollingInterval: 4000,
    // Sepolia produces a block every ~12 s, so `latest` is fresh enough
    blockTag: 'latest',
  },
}

// Network to read from when there is no wallet or it is on an unsupported network.
export const DEFAULT_CHAIN_ID = Number(import.meta.env.VITE_DEFAULT_CHAIN_ID || 31337)

const deploymentFiles = import.meta.glob('./deployments/*.json', { eager: true, import: 'default' })

export const DEPLOYMENTS = Object.fromEntries(
  Object.values(deploymentFiles).map((deployment) => [deployment.chainId, deployment]),
)

export function isSupportedChain(chainId) {
  return Boolean(NETWORKS[chainId] && DEPLOYMENTS[chainId])
}

export function explorerLink(chainId, type, value) {
  const explorer = NETWORKS[chainId]?.explorer
  return explorer ? `${explorer}/${type}/${value}` : null
}
