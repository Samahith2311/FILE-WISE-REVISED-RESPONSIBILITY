import { domAnimation, LazyMotion } from 'framer-motion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startRecovery } from './auth/passwordReset.ts'
import { parseResetLink } from './lib/reset.ts'
import { BACKEND, clearLegacySupabaseSessions } from './lib/supabase.ts'
import { SarProvider } from './sarStore.tsx'
import { StoreProvider } from './store.tsx'

// An emailed reset link. The token leaves the address bar and history before anything else happens,
// and is checked here, outside React, so it is spent only once.
const resetLink = BACKEND === 'supabase' ? parseResetLink(window.location.search) : null
if (resetLink) window.history.replaceState(null, '', window.location.pathname)
const recovery = resetLink ? startRecovery(resetLink.tokenHash) : null

clearLegacySupabaseSessions()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Only the animation features the app uses; strict stops a full `motion` component slipping back in. */}
    <LazyMotion features={domAnimation} strict>
      <StoreProvider>
        <SarProvider>
          <App recovery={recovery} />
        </SarProvider>
      </StoreProvider>
    </LazyMotion>
  </StrictMode>,
)
