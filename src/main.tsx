import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installAutoSave, requestPersistentStorage } from './lib/dataFile'
import { reconcileTrades } from './lib/reconcile'

installAutoSave()
void requestPersistentStorage().catch(() => {})
// fixes trades stored by older versions (NinjaTrader fees counted twice, duplicated AddOn trades)
void reconcileTrades().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
