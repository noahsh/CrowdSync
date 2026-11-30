import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/jetbrains-mono'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { routerBasename } from './lib/params'
import './index.css'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element missing')

createRoot(rootElement).render(
  <BrowserRouter basename={routerBasename()}>
    <App />
  </BrowserRouter>,
)
