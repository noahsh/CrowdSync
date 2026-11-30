import { Navigate, Route, Routes } from 'react-router-dom'
import Landing from './pages/Landing'
import HostConsolePage from './pages/HostConsole'
import GuestNodePage from './pages/GuestNode'
import Simulator from './pages/Simulator'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/host/:roomId" element={<HostConsolePage />} />
      <Route path="/join/:roomId" element={<GuestNodePage />} />
      <Route path="/demo" element={<Simulator />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
