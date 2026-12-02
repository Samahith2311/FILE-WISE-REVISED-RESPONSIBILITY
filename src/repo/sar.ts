import { auth } from '../auth'
import { MOCK_USERS } from '../auth/mockAuth'
import { BACKEND, getSupabase } from '../lib/supabase'
import { LocalSarRepo } from './LocalSarRepo'
import type { SarRepo } from './SarRepo'
import { SupabaseSarRepo } from './SupabaseSarRepo'

/** Picks the SAR data source the same way src/repo/index.ts picks the Repo. */
export const sarRepo: SarRepo =
  BACKEND === 'supabase' ? new SupabaseSarRepo(getSupabase()) : new LocalSarRepo(() => auth.current(), MOCK_USERS)
