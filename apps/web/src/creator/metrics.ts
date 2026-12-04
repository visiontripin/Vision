import { formatDuration, type Dashboard, type Playlist, type Share, type Stats, type Track } from '@vision/shared';
import { plural } from '../listener/music';

/**
 * Чистая логика разделов автора (этап E, ADR-0025): сводки студийных релизов,
 * дашборда и приватных ссылок.
 *
 * Здесь нет вымышленных метрик: если продукт не хранит уникальных слушателей по
 * аккаунтам, подписчиков, сохранений треков другими людьми, географии или
 * источников трафика по каналам, функции возвращают только реальные поля API и
 * локальной библиотеки.
 */

/* ---------------------------- профиль артиста ------------------------------ */

export type ArtistProfileStats = {
  tracks: number;
  albums: number;
  plays: number;
  liked: number;
  duration: number;
  topTrack: Track | null;
  latestTrack: Track | null;
  descriptions: string[];
};

export function summarizeArtist(tracks: Track[]): ArtistProfileStats {
  const albums = new Set<string>();
  const descriptions: string[] = [];
  let plays = 0;
  let liked = 0;
  let duration = 0;
  let topTrack: Track | null = null;
  let latestTrack: Track | null = null;

  for (const track of tracks) {
    if (track.album?.trim()) albums.add(track.album.trim());
    const desc = track.description?.trim();
    if (desc && !descriptions.includes(desc)) descriptions.push(desc);
    plays += track.plays;
    if (track.liked) liked += 1;
    duration += track.duration;
    if (!topTrack || track.plays > topTrack.plays) topTrack = track;
    if (!latestTrack || track.createdAt > latestTrack.createdAt) latestTrack = track;
  }

  return {
    tracks: tracks.length,
    albums: albums.size,
    plays,
    liked,
    duration,
    topTrack,
    latestTrack,
    descriptions,
  };
}

/** Плейлисты, где встречается хотя бы один трек артиста (по уже загруженным составам). */
export function artistPlaylists(
  playlists: Playlist[],
  tracksByPlaylist: Record<string, Track[]>,
  artistTrackIds: ReadonlySet<string>
): Playlist[] {
  return playlists.filter((playlist) => {
    const list = tracksByPlaylist[playlist.id];
    return Array.isArray(list) && list.some((track) => artistTrackIds.has(track.id));
  });
}

/* --------------------------- студия / загрузка ----------------------------- */

export type UploadStatus = 'decoding' | 'ready' | 'uploading' | 'done' | 'duplicate' | 'error';

export type UploadCounts = {
  total: number;
  decoding: number;
  ready: number;
  uploading: number;
  done: number;
  duplicate: number;
  error: number;
  actionable: number;
};

export function summarizeUploads(items: readonly { status: UploadStatus }[]): UploadCounts {
  const counts: UploadCounts = {
    total: items.length,
    decoding: 0,
    ready: 0,
    uploading: 0,
    done: 0,
    duplicate: 0,
    error: 0,
    actionable: 0,
  };
  for (const item of items) {
    counts[item.status] += 1;
    if (item.status === 'ready' || item.status === 'error') counts.actionable += 1;
  }
  return counts;
}

/* -------------------------- дашборд и статистика --------------------------- */

export type DashboardSummary = {
  plays: number;
  completed: number;
  completionRate: number;
  tracksPlayed: number;
  ownerPlays: number;
  sharedPlays: number;
  shareRatio: number;
  listenerFingerprints: number;
  peakDay: { day: string; plays: number } | null;
};

export function summarizeDashboard(data: Dashboard): DashboardSummary {
  const plays = Math.max(0, data.totals.plays);
  const completed = Math.max(0, data.totals.completed);
  const ownerPlays = Math.max(0, data.sources.owner);
  const sharedPlays = Math.max(0, data.sources.share);
  const completionRate = plays > 0 ? Math.min(100, Math.round((completed / plays) * 100)) : 0;
  const shareRatio = plays > 0 ? Math.min(100, Math.round((sharedPlays / plays) * 100)) : 0;

  let peakDay: { day: string; plays: number } | null = null;
  for (const day of data.byDay) {
    if (day.plays > 0 && (!peakDay || day.plays > peakDay.plays)) {
      peakDay = { day: day.day, plays: day.plays };
    }
  }

  return {
    plays,
    completed,
    completionRate,
    tracksPlayed: data.totals.tracks,
    ownerPlays,
    sharedPlays,
    shareRatio,
    listenerFingerprints: data.totals.listeners,
    peakDay,
  };
}

export function averageTrackDuration(stats: Pick<Stats, 'tracks' | 'duration'> | null): string {
  if (!stats || stats.tracks <= 0) return '—';
  return formatDuration(stats.duration / stats.tracks);
}

/** Относительное время для таблиц автора («только что», «3 ч назад», «5 дн назад»). */
export function formatRelativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'ещё не открывали';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return 'неизвестно когда';
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.round(hours / 24);
  return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
}

/* ----------------------------- приватные ссылки ---------------------------- */

export type ShareState = 'active' | 'revoked' | 'expired' | 'exhausted';

export type ShareFilter = 'active' | 'all' | 'tracks' | 'playlists' | 'inactive';

export function shareState(share: Share, now = Date.now()): ShareState {
  if (share.revokedAt) return 'revoked';
  if (share.expiresAt) {
    const expires = Date.parse(share.expiresAt);
    if (Number.isFinite(expires) && expires <= now) return 'expired';
  }
  if (share.maxPlays !== null && share.plays >= share.maxPlays) return 'exhausted';
  return 'active';
}

export function isDeadShare(share: Share, now = Date.now()): boolean {
  return shareState(share, now) !== 'active';
}

export function shareStateLabel(share: Share, now = Date.now()): string {
  const state = shareState(share, now);
  if (state === 'revoked') return 'Отозвана';
  if (state === 'expired') return 'Истекла';
  if (state === 'exhausted') return 'Лимит исчерпан';
  if (share.expiresAt) {
    const at = new Date(share.expiresAt);
    if (!Number.isNaN(at.getTime())) return `Активна до ${at.toLocaleDateString('ru-RU')}`;
  }
  return 'Бессрочная';
}

export type SharesSummary = {
  total: number;
  active: number;
  inactive: number;
  opens: number;
  streams: number;
  downloads: number;
  visitors: number;
  comments: number;
};

export function summarizeShares(shares: readonly Share[], now = Date.now()): SharesSummary {
  const summary: SharesSummary = {
    total: shares.length,
    active: 0,
    inactive: 0,
    opens: 0,
    streams: 0,
    downloads: 0,
    visitors: 0,
    comments: 0,
  };
  for (const share of shares) {
    if (isDeadShare(share, now)) summary.inactive += 1;
    else summary.active += 1;
    summary.opens += share.plays;
    summary.streams += share.stats?.hits?.stream ?? 0;
    summary.downloads += share.stats?.hits?.download ?? 0;
    summary.visitors += share.stats?.visitors ?? 0;
    summary.comments += share.comments ?? 0;
  }
  return summary;
}

export function filterShares(
  shares: readonly Share[],
  filter: ShareFilter,
  query: string,
  resolveTitle: (share: Share) => string,
  now = Date.now()
): Share[] {
  const needle = query.trim().toLowerCase();
  return shares.filter((share) => {
    const dead = isDeadShare(share, now);
    if (filter === 'active' && dead) return false;
    if (filter === 'inactive' && !dead) return false;
    if (filter === 'tracks' && share.targetKind !== 'track') return false;
    if (filter === 'playlists' && share.targetKind !== 'playlist') return false;
    if (!needle) return true;
    const text = `${share.title ?? ''} ${resolveTitle(share)}`.toLowerCase();
    return text.includes(needle);
  });
}
