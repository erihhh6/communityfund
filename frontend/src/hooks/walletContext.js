import { createContext } from 'react'

// Kept separate from WalletProvider.jsx so component files export only components (fast refresh).
export const WalletContext = createContext(null)
