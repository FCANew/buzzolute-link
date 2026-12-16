import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/noto-sans-thai'
import './index.css'
import App from './App.tsx'
import { Capacitor } from '@capacitor/core'
import { markReady } from './lib/ota'

markReady()

// Android draws the app edge-to-edge under the status bar; guarantee room for it
// even on WebViews that report a 0 safe-area inset.
if (Capacitor.getPlatform() === 'android') {
  document.documentElement.style.setProperty('--safe-min-top', '40px')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
