import { domAnimation, LazyMotion } from 'framer-motion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
<<<<<<< HEAD
import { SarProvider } from './sarStore.tsx'
=======
import { clearLegacySupabaseSessions } from './lib/supabase.ts'
>>>>>>> 1c7fb25fea03343df04a7dc0574d2d4bd9079d31
import { StoreProvider } from './store.tsx'

clearLegacySupabaseSessions()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Only the animation features the app uses; strict stops a full `motion` component slipping back in. */}
    <LazyMotion features={domAnimation} strict>
      <StoreProvider>
        <SarProvider>
          <App />
        </SarProvider>
      </StoreProvider>
    </LazyMotion>
  </StrictMode>,
)
