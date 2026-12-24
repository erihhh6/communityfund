import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { ClayDefs } from './components/clay'
import Footer from './components/Footer'
import Header from './components/Header'
import WalletProvider from './components/WalletProvider'
import CampaignDetails from './pages/CampaignDetails'
import CreateCampaign from './pages/CreateCampaign'
import Home from './pages/Home'
import NotFound from './pages/NotFound'
import Round from './pages/Round'

export default function App() {
  return (
    <WalletProvider>
      <BrowserRouter>
        <ClayDefs />
        <Header />
        <main className="container main">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/create" element={<CreateCampaign />} />
            <Route path="/campaign/:address" element={<CampaignDetails />} />
            <Route path="/round" element={<Round />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
        <Footer />
      </BrowserRouter>
    </WalletProvider>
  )
}
