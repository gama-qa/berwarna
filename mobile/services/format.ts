/** Human-readable sizes in Indonesian notation (decimal units, as storage settings show them). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '–';
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 })} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6).toLocaleString('id-ID')} MB`;
  return `${Math.max(0, Math.round(bytes / 1e3)).toLocaleString('id-ID')} KB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return 'kurang dari 1 menit';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `sekitar ${minutes} menit`;
  const hours = Math.floor(minutes / 60);
  return `sekitar ${hours} jam ${minutes % 60} menit`;
}
