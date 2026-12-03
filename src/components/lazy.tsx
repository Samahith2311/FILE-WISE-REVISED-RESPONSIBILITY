/** The views and admin forms that are downloaded only when first shown. */
import { Component, lazy, Suspense, type ReactNode } from 'react'

export const ActivityLog = lazy(() => import('./ActivityLog').then((m) => ({ default: m.ActivityLog })))
export const FacultyView = lazy(() => import('./FacultyView').then((m) => ({ default: m.FacultyView })))
export const CriteriaView = lazy(() => import('./Insights').then((m) => ({ default: m.CriteriaView })))
export const SarReport = lazy(() => import('./SarReport').then((m) => ({ default: m.SarReport })))
export const Notifications = lazy(() => import('./Notifications').then((m) => ({ default: m.Notifications })))
export const SettingsMenu = lazy(() => import('./AdminForms').then((m) => ({ default: m.SettingsMenu })))
export const AddFileForm = lazy(() => import('./AdminForms').then((m) => ({ default: m.AddFileForm })))
export const AddYearDialog = lazy(() => import('./AdminForms').then((m) => ({ default: m.AddYearDialog })))
export const DeleteFilesDialog = lazy(() => import('./AdminForms').then((m) => ({ default: m.DeleteFilesDialog })))
export const DeleteDialog = lazy(() => import('./AdminForms').then((m) => ({ default: m.DeleteDialog })))
export const DeleteYearDialog = lazy(() => import('./AdminForms').then((m) => ({ default: m.DeleteYearDialog })))
export const ManagePeople = lazy(() => import('./ManagePeople').then((m) => ({ default: m.ManagePeople })))

/** A download can fail (offline, or a tab left open across a new deployment): say so instead of going blank. */
class LoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <p role="alert" className="text-sm text-slate-ink">
        This part could not be loaded.{' '}
        <button type="button" onClick={() => window.location.reload()} className="rounded underline focus-ring-light">
          Reload the page
        </button>
      </p>
    )
  }
}

export function Lazy({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return (
    <LoadBoundary>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LoadBoundary>
  )
}
