import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import Agent from './pages/Agent'
import Chat from './pages/Chat'
import Itinerary from './pages/Itinerary'
import Sistema from './pages/Sistema'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Chat />} />
          <Route path="chat" element={<Chat />} />
          <Route path="agente" element={<Agent />} />
          <Route path="sistema" element={<Sistema />} />
          <Route path="rutas/:id" element={<Itinerary />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
