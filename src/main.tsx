import { domAnimation, LazyMotion } from 'framer-motion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { SarProvider } from './sarStore.tsx'
import { StoreProvider } from './store.tsx'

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
