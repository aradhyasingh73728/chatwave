import { getSupabaseAdmin } from '../config/supabase.js';

/**
 * Removes expired 24-hour status entries and their associated Storage objects.
 */
export async function runExpiredStatusCleanup(): Promise<{ removedRecords: number; removedFiles: number }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { removedRecords: 0, removedFiles: 0 };
  }

  const nowIso = new Date().toISOString();
  const { data: expiredRows, error } = await supabase
    .from('statuses')
    .select('id, media_path')
    .lt('expires_at', nowIso);

  if (error || !expiredRows || expiredRows.length === 0) {
    return { removedRecords: 0, removedFiles: 0 };
  }

  const mediaPaths = expiredRows
    .map((r) => r.media_path as string | null)
    .filter((p): p is string => Boolean(p));

  let removedFiles = 0;
  if (mediaPaths.length > 0) {
    const { data: removed } = await supabase.storage.from('status-media').remove(mediaPaths);
    removedFiles = removed?.length ?? 0;
  }

  const ids = expiredRows.map((r) => r.id as string);
  await supabase.from('statuses').delete().in('id', ids);

  return {
    removedRecords: ids.length,
    removedFiles,
  };
}

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

export function startStatusCleanupScheduler(): void {
  if (cleanupTimer) return;
  // Run every 15 minutes
  cleanupTimer = setInterval(() => {
    runExpiredStatusCleanup().catch((err) => {
      console.error('[StatusCleanup] Error cleaning expired statuses:', err);
    });
  }, 15 * 60 * 1000);
}
