import { FunctionsHttpError } from '@supabase/supabase-js'
import { managePeople, type PeopleRequest, type PeopleResult } from '../../supabase/functions/_shared/people.ts'
import { getSupabase } from '../lib/supabase'
import type { User } from '../types'
import { localPeople } from './LocalPeople'

/**
 * "Manage people". With Supabase every request goes to the manage-users Edge Function,
 * which checks the caller; the service-role key stays there.
 */
export async function callPeople(request: PeopleRequest, actor: User): Promise<PeopleResult> {
  // Spelled out, not BACKEND: the bundler drops this branch, and with it the demo passwords,
  // only when it can see the build-time value here.
  if (import.meta.env.VITE_DATA_BACKEND !== 'supabase') return managePeople(localPeople(actor), actor.id, request)
  const { data, error } = await getSupabase().functions.invoke<PeopleResult>('manage-users', { body: request })
  if (!error) return data ?? {}
  if (error instanceof FunctionsHttpError) {
    const body = (await (error.context as Response).json().catch(() => null)) as { error?: string; message?: string } | null
    throw new Error(body?.error ?? body?.message ?? 'The request was refused.')
  }
  throw new Error('Could not reach the server. Check your connection, and that the manage-users function is deployed.')
}
