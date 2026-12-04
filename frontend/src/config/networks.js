// Rețelele suportate. O rețea e utilizabilă doar dacă există și deployments/<chainId>.json (npm run sync).
export const NETWORKS = {
  31337: {
    chainId: 31337,
    hexChainId: '0x7a69',
    name: 'Anvil (local)',
    rpcUrl: import.meta.env.VITE_ANVIL_RPC_URL || 'http://127.0.0.1:8545',
    explorer: null,
    // anvil minează un bloc la fiecare tranzacție, deci merită verificat des
    pollingInterval: 1000,
    // Pe anvil, fără tranzacții nu apar blocuri noi, iar `latest` rămâne cu ora ultimului bloc:
    // o campanie expirată ar apărea încă activă și estimarea pentru refund ar da revert.
    // `pending` folosește ora curentă, exact ca blocul în care va intra tranzacția.
    blockTag: 'pending',
  },
  11155111: {
    chainId: 11155111,
    hexChainId: '0xaa36a7',
    name: 'Sepolia',
    rpcUrl: import.meta.env.VITE_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
    explorer: 'https://sepolia.etherscan.io',
    pollingInterval: 4000,
    // pe Sepolia apare un bloc la ~12 s, deci `latest` e suficient de proaspăt
    blockTag: 'latest',
  },
}

// Rețeaua citită când portofelul lipsește sau e pe o rețea nesuportată.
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
