import { createContext } from 'react'

// Separat de WalletProvider.jsx, ca fișierele cu componente să exporte doar componente (fast refresh).
export const WalletContext = createContext(null)
