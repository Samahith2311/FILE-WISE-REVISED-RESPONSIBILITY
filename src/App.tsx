import { MotionConfig } from 'framer-motion'
import { useEffect, useState, type ReactNode } from 'react'
import { ActivityLog } from './components/ActivityLog'
import { DomainBoxes } from './components/DomainBoxes'
import { FacultyView } from './components/FacultyView'
import { Footer, Header } from './components/Header'
import { CriteriaView, NeedsAttention, PeopleView } from './components/Insights'
import { LandingPage } from './components/landing/LandingPage'
import { LoginScreen } from './components/LoginScreen'
import { QarSheet } from './components/QarSheet'
import { useStore } from './store'

type View = 'files' | 'attention' | 'criteria' | 'faculty' | 'people' | 'qar' | 'activity'

const VIEWS: Array<{ id: View; label: string; render: () => ReactNode }> = [
  { id: 'files', label: 'Files', render: () => <DomainBoxes /> },
  { id: 'attention', label: 'Needs attention', render: () => <NeedsAttention /> },
  { id: 'criteria', label: 'Criteria', render: () => <CriteriaView /> },
  { id: 'faculty', label: 'Faculty', render: () => <FacultyView /> },
  { id: 'people', label: 'People', render: () => <PeopleView /> },
  { id: 'qar', label: 'QAR sheet', render: () => <QarSheet /> },
  { id: 'activity', label: 'Activity log', render: () => <ActivityLog /> },
]

export default function App() {
  const { user, state, error, clearError } = useStore()
  const [view, setView] = useState<View>('files')
  // Signed-out visitors see the landing page; any "Sign in" there opens the login screen.
  const [showLogin, setShowLogin] = useState(false)

  // Reset after sign-in so signing out returns to the landing page instead of LoginScreen.
  useEffect(() => {
    if (user) setShowLogin(false)
  }, [user])

  if (!user) {
    const go = (login: boolean) => {
      setShowLogin(login)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    return showLogin ? <LoginScreen onBack={() => go(false)} /> : <LandingPage onSignIn={() => go(true)} />
  }

  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[0]!

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col print:block print:min-h-0">
        <Header>
          {/* Padding keeps the focus outline inside the scroll area, which would otherwise clip it. */}
          <nav className="flex gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Views">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                aria-current={v.id === view ? 'page' : undefined}
                className={`min-h-10 whitespace-nowrap rounded-full px-4 text-sm transition-colors focus-ring-dark ${
                  v.id === view ? 'bg-cream/14 font-medium text-cream' : 'text-mist-light hover:bg-cream/8 hover:text-cream'
                }`}
              >
                {v.label}
              </button>
            ))}
          </nav>
        </Header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 print:max-w-none print:p-0">
          {state ? current.render() : <p className="text-sm text-slate-ink">Loading files</p>}
        </main>
        <Footer />
      </div>
      {error && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border-l-4 border-coral bg-midnight px-4 py-2 text-sm text-cream shadow-lg print:hidden"
        >
          {error}
          <button type="button" onClick={clearError} className="rounded text-mist underline hover:text-cream focus-ring-dark">
            Dismiss
          </button>
        </div>
      )}
    </MotionConfig>
  )
}
