/** SAR data for the signed-in user, shared by the header bell, the SAR report and the notifications. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { sarRepo } from './repo/sar'
import type { SarData, SarRepo } from './repo/SarRepo'
import { useStore } from './store'
import type { User } from './types'

interface SarStore {
  /** Null until loaded. */
  data: SarData | null
  loadError: string | null
  unread: number
  /** Runs one SAR action and reloads. Errors are thrown to the caller, which shows them in place. */
  act<T>(action: (repo: SarRepo, user: User) => Promise<T>): Promise<T>
  /** No reload: the caller must open the link while the click still counts. */
  downloadUrl(submissionId: string): Promise<string>
}

const SarContext = createContext<SarStore | null>(null)

export function SarProvider({ children }: { children: ReactNode }) {
  const { user } = useStore()
  const [data, setData] = useState<SarData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const userId = user?.id

  useEffect(() => {
    setData(null)
    setLoadError(null)
    if (!userId) return
    let alive = true
    let delivered = false
    const show = (d: SarData) => {
      if (!alive) return
      delivered = true
      setData(d)
      setLoadError(null)
    }
    const off = sarRepo.subscribe(show)
    sarRepo.load().then(
      // A subscription result that arrived first is newer than this one.
      (d) => !delivered && show(d),
      (e) => alive && setLoadError(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      alive = false
      off()
    }
  }, [userId])

  const act = useCallback(
    async <T,>(action: (repo: SarRepo, user: User) => Promise<T>): Promise<T> => {
      if (!user) throw new Error('Sign in first.')
      try {
        return await action(sarRepo, user)
      } finally {
        // Without waiting for realtime, which also covers a dropped channel.
        await sarRepo.load().then(setData, (e) => console.error('SAR reload failed', e))
      }
    },
    [user],
  )

  const value = useMemo<SarStore>(
    () => ({
      data,
      loadError,
      unread: data?.notifications.filter((n) => !n.readAt).length ?? 0,
      act,
      downloadUrl: (id) => sarRepo.getDownloadUrl(id),
    }),
    [data, loadError, act],
  )

  return <SarContext.Provider value={value}>{children}</SarContext.Provider>
}

export function useSar(): SarStore {
  const store = useContext(SarContext)
  if (!store) throw new Error('useSar must be used inside <SarProvider>.')
  return store
}
