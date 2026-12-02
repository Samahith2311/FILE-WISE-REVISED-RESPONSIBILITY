/**
 * Stands in for @supabase/functions-js (see vite.config.ts). The app does not use it, but
 * createClient imports it. To use Edge Functions, remove the alias there.
 */
export class FunctionsClient {}
export class FunctionsError extends Error {}
export class FunctionsFetchError extends Error {}
export class FunctionsHttpError extends Error {}
export class FunctionsRelayError extends Error {}
export const FunctionRegion = {}
