import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Dashboard, Playlist, Share, Track } from '@vision/shared';
import {
  artistPlaylists,
  averageTrackDuration,
  filterShares,
  formatRelativeTime,
  isDeadShare,
  shareState,
  shareStateLabel,
  summarizeArtist,
  summarizeDashboard,
  summarizeShares,
  summarizeUploads,
} from './creator/metrics';
import { isRouteActive, NAV_GROUPS } from './nav';

/**
 * Разделы автора (этап E, ADR-0025): профиль артиста, студия / загрузка,
 * дашборд, статистика и приватные ссылки.
 */

const NOW = Date.parse('2026-12-04T12:00:00.000Z');
const DAY = 86_400_000;
const iso = (daysDelta: number) => new Date(NOW + daysDelta * DAY).toISOString();

const track = (patch: Partial<Track> & { id: string }): Track => ({
  title: `Трек ${patch.id}`,
  artist: 'Артист',
  album: null,
  genre: null,
  description: null,
  mime: 'audio/mpeg',
  size: 1024,
  duration: 180,
  peaks: null,
  cover: false,
  plays: 0,
  liked: false,
  createdAt: iso(-2),
  ...patch,
});

const share = (patch: Partial<Share> & { id: string }): Share => ({
  targetKind: 'track',
  targetId: 't1',
  title: null,
  expiresAt: null,
  maxPlays: null,
  plays: 0,
  revokedAt: null,
  lastSeenAt: null,
  createdAt: iso(-1),
  ...patch,
});

const root = path.resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');

/* ----------------------------- профиль артиста ----------------------------- */

test('профиль артиста: сводка считает альбомы, прослушивания, лайки и описания без выдуманных полей', () => {
  const list = [
    track({
      id: 'a',
      album: 'Ночной эфир',
      plays: 7,
      liked: true,
      duration: 210,
      description: 'Полевая запись на рассвете',
      createdAt: iso(-5),
    }),
    track({
      id: 'b',
      album: 'Ночной эфир',
      plays: 12,
      liked: false,
      duration: 190,
      description: 'Полевая запись на рассвете',
      createdAt: iso(-1),
    }),
    track({ id: 'c', album: 'Синтез', plays: 3, liked: true, duration: 100, description: 'Модульный этюд' }),
  ];

  const summary = summarizeArtist(list);
  assert.equal(summary.tracks, 3);
  assert.equal(summary.albums, 2);
  assert.equal(summary.plays, 22);
  assert.equal(summary.liked, 2);
  assert.equal(summary.duration, 500);
  assert.equal(summary.topTrack?.id, 'b');
  assert.equal(summary.latestTrack?.id, 'b');
  assert.deepEqual(summary.descriptions, ['Полевая запись на рассвете', 'Модульный этюд']);
});

test('профиль артиста: находит плейлисты пользователя с треками этого артиста', () => {
  const playlists: Playlist[] = [
    { id: 'p1', name: 'Утро', description: null, createdAt: iso(-3), trackCount: 2, duration: 300 },
    { id: 'p2', name: 'Чужое', description: null, createdAt: iso(-2), trackCount: 1, duration: 180 },
  ];
  const map = {
    p1: [track({ id: 'hit' }), track({ id: 'other' })],
    p2: [track({ id: 'other' })],
  };

  const matched = artistPlaylists(playlists, map, new Set(['hit']));
  assert.deepEqual(matched.map((item) => item.id), ['p1']);
});

/* ---------------------------- студия и загрузка ---------------------------- */

test('студия: счётчики очереди загрузки разделяют готовые, дубликаты и ошибки', () => {
  const counts = summarizeUploads([
    { status: 'decoding' },
    { status: 'ready' },
    { status: 'ready' },
    { status: 'done' },
    { status: 'duplicate' },
    { status: 'error' },
  ]);

  assert.equal(counts.total, 6);
  assert.equal(counts.decoding, 1);
  assert.equal(counts.ready, 2);
  assert.equal(counts.done, 1);
  assert.equal(counts.duplicate, 1);
  assert.equal(counts.error, 1);
  assert.equal(counts.actionable, 3, 'к отправке или повтору готовы ready + error');
});

/* -------------------------- дашборд и статистика --------------------------- */

test('дашборд: доля дослушиваний, гостевых ссылок и пиковый день считаются из реальных событий', () => {
  const dashboard: Dashboard = {
    since: '2026-11-05',
    until: '2026-12-04',
    days: 30,
    tz: 0,
    totals: { plays: 20, completed: 15, tracks: 4, listeners: 3, sharedPlays: 5 },
    sources: { owner: 15, share: 5 },
    byDay: [
      { day: '2026-12-02', plays: 3, completed: 2, shared: 1 },
      { day: '2026-12-03', plays: 9, completed: 7, shared: 3 },
      { day: '2026-12-04', plays: 8, completed: 6, shared: 1 },
    ],
    topTracks: [],
    listeners: [],
    hint: null,
  };

  const summary = summarizeDashboard(dashboard);
  assert.equal(summary.completionRate, 75);
  assert.equal(summary.shareRatio, 25);
  assert.deepEqual(summary.peakDay, { day: '2026-12-03', plays: 9 });
  assert.equal(averageTrackDuration({ tracks: 0, duration: 0 }), '—');
  assert.equal(averageTrackDuration({ tracks: 3, duration: 360 }), '2:00');
});

test('относительное время корректно форматирует минуты, часы и дни', () => {
  assert.equal(formatRelativeTime(null, NOW), 'ещё не открывали');
  assert.equal(formatRelativeTime(new Date(NOW - 10_000).toISOString(), NOW), 'только что');
  assert.equal(formatRelativeTime(new Date(NOW - 15 * 60_000).toISOString(), NOW), '15 мин назад');
  assert.equal(formatRelativeTime(new Date(NOW - 4 * 3_600_000).toISOString(), NOW), '4 ч назад');
  assert.equal(formatRelativeTime(iso(-2), NOW), '2 дня назад');
});

/* ----------------------------- приватные ссылки ---------------------------- */

test('ссылки: состояния активной, отозванной, истёкшей и исчерпанной различаются', () => {
  const active = share({ id: 's1', expiresAt: iso(7), plays: 2, maxPlays: 5 });
  const revoked = share({ id: 's2', revokedAt: iso(-1) });
  const expired = share({ id: 's3', expiresAt: iso(-1) });
  const exhausted = share({ id: 's4', plays: 5, maxPlays: 5 });

  assert.equal(shareState(active, NOW), 'active');
  assert.equal(isDeadShare(active, NOW), false);
  assert.match(shareStateLabel(active, NOW), /^Активна до /);

  assert.equal(shareState(revoked, NOW), 'revoked');
  assert.equal(shareStateLabel(revoked, NOW), 'Отозвана');
  assert.equal(shareState(expired, NOW), 'expired');
  assert.equal(shareStateLabel(expired, NOW), 'Истекла');
  assert.equal(shareState(exhausted, NOW), 'exhausted');
  assert.equal(shareStateLabel(exhausted, NOW), 'Лимит исчерпан');
});

test('ссылки: сводка и фильтрация по статусу, виду объекта и поиску', () => {
  const list: Share[] = [
    share({
      id: 's1',
      targetKind: 'track',
      targetId: 't1',
      title: 'Демо для радио',
      plays: 4,
      comments: 2,
      stats: { hits: { stream: 3, download: 1 }, visitors: 2, lastHitAt: iso(-1) },
    }),
    share({
      id: 's2',
      targetKind: 'playlist',
      targetId: 'p1',
      title: 'Альбом целиком',
      revokedAt: iso(-1),
      plays: 6,
      stats: { hits: { stream: 5 }, visitors: 4, lastHitAt: iso(-1) },
    }),
  ];

  const summary = summarizeShares(list, NOW);
  assert.deepEqual(summary, {
    total: 2,
    active: 1,
    inactive: 1,
    opens: 10,
    streams: 8,
    downloads: 1,
    visitors: 6,
    comments: 2,
  });

  const resolve = (item: Share) => (item.targetId === 't1' ? 'Рассвет Синтез' : 'Ночной сборник');
  assert.deepEqual(filterShares(list, 'active', '', resolve, NOW).map((s) => s.id), ['s1']);
  assert.deepEqual(filterShares(list, 'inactive', '', resolve, NOW).map((s) => s.id), ['s2']);
  assert.deepEqual(filterShares(list, 'playlists', '', resolve, NOW).map((s) => s.id), ['s2']);
  assert.deepEqual(filterShares(list, 'all', 'рассвет', resolve, NOW).map((s) => s.id), ['s1']);
  assert.deepEqual(filterShares(list, 'all', 'альбом', resolve, NOW).map((s) => s.id), ['s2']);
});

/* ------------------------------ договорённости ------------------------------ */

test('маршруты и навигация этапа E подключены, слои CSS и лимиты ADR-0025 соблюдены', () => {
  const hrefs = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.href));
  for (const href of ['#/studio', '#/dashboard', '#/stats', '#/shares']) {
    assert.ok(hrefs.includes(href), `${href} есть в навигации`);
  }
  assert.equal(isRouteActive('#/studio', '/studio'), true);

  const app = read('src/App.tsx');
  for (const page of ['StudioPage', 'DashboardPage', 'StatsPage', 'SharesPage', 'ArtistPage']) {
    assert.match(app, new RegExp(`<${page}\\b`), `${page} рендерится в App.tsx`);
  }
  assert.match(app, /route === '\/studio'/, 'маршрут #/studio подключён');

  const main = read('src/main.tsx');
  const listenerIdx = main.indexOf("'./styles/listener.css'");
  const creatorIdx = main.indexOf("'./styles/creator.css'");
  assert.ok(listenerIdx !== -1 && creatorIdx > listenerIdx, 'creator.css подключается после listener.css');

  const css = read('src/styles/creator.css');
  assert.match(css, /@media \(max-width: 1099px\)/, 'планшет: до 1099 px');
  assert.match(css, /@media \(max-width: 719px\)/, 'телефон: до 719 px');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'поддержан reduced motion');
  assert.doesNotMatch(css, /#ff5a1f|#ff6338/i, 'цвет акцента берётся из токенов');

  const pages = read('src/pages.tsx');
  for (const moved of ['DashboardPage', 'StatsPage', 'SharesPage']) {
    assert.doesNotMatch(pages, new RegExp(`export function ${moved}\\b`), `${moved} вынесен из pages.tsx`);
  }
});

test('честные состояния автора и загрузка обложки по реальному контракту API', () => {
  const upload = read('src/components/UploadModal.tsx');
  const edit = read('src/components/EditTrackModal.tsx');
  const dashboard = read('src/creator/DashboardPage.tsx');
  const stats = read('src/creator/StatsPage.tsx');
  const shares = read('src/creator/SharesPage.tsx');
  const artist = read('src/listener/ArtistPage.tsx');
  const studio = read('src/creator/StudioPage.tsx');

  assert.match(upload, /api\.uploadCover\(created\.id,\s*coverFile\)/, 'обложка отправляется в PUT /api/tracks/:id/cover');
  assert.match(edit, /api\.uploadCover\(track\.id,\s*coverFile\)/, 'редактирование сохраняет обложку на сервере');
  assert.match(dashboard, /Уникальных слушателей по аккаунтам, подписчиков/, 'дашборд честно описывает границы данных');
  assert.match(stats, /Счётчики уникальных слушателей и подписчиков появятся только/, 'статистика не выдумывает метрики');
  assert.match(shares, /sha256-хеш/, 'раздел ссылок объясняет одноразовый токен');
  assert.match(artist, /подписки на артиста здесь нет/, 'профиль артиста не имитирует Follow');
  assert.match(studio, /Черновиков, отложенной публикации/, 'студия честно говорит об отсутствии черновиков');

  for (const source of [upload, edit, dashboard, stats, shares, artist, studio]) {
    assert.doesNotMatch(source, /lorem|placeholder\.com|picsum|unsplash/i, 'нет демонстрационных заглушек');
  }
});
