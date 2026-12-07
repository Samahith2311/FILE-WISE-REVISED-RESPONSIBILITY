import { MotionConfig } from 'framer-motion'
import { useEffect, useState, type ReactNode } from 'react'
import { DomainBoxes } from './components/DomainBoxes'
import { GlobalSearch } from './components/GlobalSearch'
import { Footer, Header } from './components/Header'
import { ActivityLog, CriteriaView, FacultyView, Lazy, ManagePeople, Notifications, SarReport } from './components/lazy'
import { LoginScreen } from './components/LoginScreen'
import { ResetPassword, type ResetExit } from './components/ResetPassword'
import type { Recovery } from './auth/passwordReset'
import { UPDATED_MESSAGE } from './lib/reset'
import { isSuperAdmin } from './lib/roles'
import { useStore } from './store'
import type { DeptFile } from './types'

type View = 'files' | 'criteria' | 'faculty' | 'activity' | 'sar' | 'notifications' | 'accounts'

/** Links between views: the file or person (faculty id) a link asked for, and how to ask. */
interface Nav {
  target: DeptFile | null
  person: string | null
  openFile: (file: DeptFile) => void
  openPerson: (facultyId: string) => void
}

const VIEWS: Array<{ id: View; label: string; superOnly?: boolean; render: (nav: Nav) => ReactNode }> = [
  { id: 'files', label: 'Files', render: ({ target, openPerson }) => <DomainBoxes initialFile={target} onOpenPerson={openPerson} /> },
  { id: 'criteria', label: 'Criteria', render: () => <CriteriaView /> },
  { id: 'faculty', label: 'Faculty', render: ({ person }) => <FacultyView initialPerson={person} /> },
  { id: 'activity', label: 'Activity log', render: () => <ActivityLog /> },
  { id: 'sar', label: 'SAR Report', render: () => <SarReport /> },
  { id: 'notifications', label: 'Notifications', render: ({ openFile }) => <Notifications onOpenFile={openFile} /> },
  { id: 'accounts', label: 'Manage people', superOnly: true, render: () => <ManagePeople /> },
]

/** Placeholder cards while the data or a view is on its way. */
function Skeleton() {
  return (
    <div role="status" className="grid gap-3 sm:grid-cols-3">
      <span className="sr-only">Loading files</span>
      {[0, 1, 2].map((n) => (
        <div key={n} aria-hidden="true" className="h-44 animate-pulse rounded-2xl border border-sand bg-white motion-reduce:animate-none" />
      ))}
    </div>
  )
}

export default function App({ recovery: opened }: { recovery: Recovery | null }) {
  const { user, state, error, clearError, signOut } = useStore()
  // Set while an emailed reset link is being handled; it comes before every other screen.
  const [recovery, setRecovery] = useState(opened)
  const [entry, setEntry] = useState<{ forgot?: boolean; notice?: string }>({})
  const [view, setView] = useState<View>('files')
  const [target, setTarget] = useState<DeptFile | null>(null)
  const [person, setPerson] = useState<string | null>(null)
  // Counts links followed, so a link to the tab already shown (from the search on every tab)
  // starts that view afresh with the file or person open.
  const [visit, setVisit] = useState(0)
  // A tab chosen by hand forgets the linked file and person.
  const show = (id: View) => {
    setTarget(null)
    setPerson(null)
    setView(id)
  }
  const openFile = (file: DeptFile) => {
    setTarget(file)
    setPerson(null)
    setView('files')
    setVisit((n) => n + 1)
  }
  const openPerson = (facultyId: string) => {
    setTarget(null)
    setPerson(facultyId)
    setView('faculty')
    setVisit((n) => n + 1)
  }
  // Cleared on sign-in, so a later sign-out shows a plain login screen.
  useEffect(() => {
    if (user) setEntry({})
  }, [user])

  if (recovery) {
    const leave = async (to: ResetExit) => {
      // A session this tab already had ends too: the next screen is for signing in.
      await signOut().catch(() => {})
      setEntry({ forgot: to === 'forgot', notice: to === 'updated' ? UPDATED_MESSAGE : undefined })
      setRecovery(null)
    }
    return <ResetPassword recovery={recovery} onExit={(to) => void leave(to)} />
  }

  if (!user) return <LoginScreen {...entry} />

  // Route guard: a view the account may not see is neither listed nor rendered.
  const views = VIEWS.filter((v) => !v.superOnly || isSuperAdmin(user.role))
  const current = views.find((v) => v.id === view) ?? views[0]!

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col print:block print:min-h-0">
        <Header onNotifications={() => show('notifications')}>
          <div className="flex items-center gap-2 pr-2">
            {/* Padding keeps the focus outline inside the scroll area, which would otherwise clip it. */}
            <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Views">
              {views.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => show(v.id)}
                  aria-current={v.id === view ? 'page' : undefined}
                  className={`min-h-10 whitespace-nowrap rounded-full px-4 text-sm transition-colors focus-ring-dark ${
                    v.id === view ? 'bg-cream/14 font-medium text-cream' : 'text-mist-light hover:bg-cream/8 hover:text-cream'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </nav>
            {/* The search on every tab: People (the whole teachers list), then Files. */}
            <GlobalSearch onOpenPerson={openPerson} onOpenFile={openFile} />
          </div>
        </Header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 print:max-w-none print:p-0">
          {state ? (
            <Lazy key={`${current.id}-${visit}`} fallback={<Skeleton />}>
              {current.render({ target, person, openFile, openPerson })}
            </Lazy>
          ) : (
            <Skeleton />
          )}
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
