/**
 * Stands in for @supabase/storage-js and @supabase/functions-js (see vite.config.ts). The
 * app uses neither, but createClient imports both. To use Storage or Edge Functions,
 * remove the aliases there.
 */
export class StorageClient {}
export class StorageApiError extends Error {}
export class FunctionsClient {}
export class FunctionsError extends Error {}
export class FunctionsFetchError extends Error {}
export class FunctionsHttpError extends Error {}
export class FunctionsRelayError extends Error {}
export const FunctionRegion = {}
