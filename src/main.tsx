import './styles/base.css'
import './scene/fonts/fonts.css'
import './styles/client.css'
import './styles/client-features.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'

const editable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable)

document.addEventListener('selectstart', (e) => { if (!editable(e.target)) e.preventDefault() })
document.addEventListener('contextmenu', (e) => { if (!editable(e.target)) e.preventDefault() })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
