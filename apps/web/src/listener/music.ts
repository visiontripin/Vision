import { formatDuration, type Track } from '@vision/shared';

/**
 * Чистая логика разделов слушателя (этап D, ADR-0025): сортировка, фильтры,
 * группировка по артистам и альбомам, сборка «Моей волны», поиск.
 *
 * Здесь нет React и хранилища: всё считается из треков библиотеки, поэтому
 * проверяется обычными тестами (`listener.test.ts`) и не подменяет данные
 * вымышленными — нет данных, значит пустой результат.
 */

const DAY_MS = 86_400_000;

/** Склонение после числительных: 1 трек, 2 трека, 5 треков. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 19) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export const tracksCount = (count: number) => `${count} ${plural(count, 'трек', 'трека', 'треков')}`;

export const normalize = (value: string) => value.trim().toLowerCase();

/* -------------------------------- сортировка ------------------------------- */

export const SORTS = [
  { value: 'recent', label: 'Сначала новые' },
  { value: 'title', label: 'По названию' },
  { value: 'plays', label: 'По прослушиваниям' },
  { value: 'duration', label: 'По длительности' },
] as const;

export type SortValue = (typeof SORTS)[number]['value'];

export function sortTracks(tracks: Track[], sort: SortValue): Track[] {
  const sorted = [...tracks];
  if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  else if (sort === 'plays') sorted.sort((a, b) => b.plays - a.plays);
  else if (sort === 'duration') sorted.sort((a, b) => b.duration - a.duration);
  // при равных датах порядок исходного списка сохраняется
  else sorted.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return sorted;
}

/** Поиск по строковым полям трека. `needle` уже в нижнем регистре. */
export function trackMatches(track: Track, needle: string): boolean {
  if (!needle) return true;
  return `${track.title} ${track.artist} ${track.album ?? ''} ${track.genre ?? ''}`
    .toLowerCase()
    .includes(needle);
}

export function filterTracks(tracks: Track[], search: string, genre: string | null, sort: SortValue): Track[] {
  const needle = normalize(search);
  const filtered = tracks.filter((track) => {
    if (genre && track.genre !== genre) return false;
    return trackMatches(track, needle);
  });
  return sortTracks(filtered, sort);
}

/* -------------------------------- группировка ------------------------------ */

export type ArtistGroup = {
  name: string;
  tracks: Track[];
  albums: string[];
  genres: string[];
  plays: number;
  duration: number;
  /** трек для обложки: первый с настоящей обложкой, иначе первый вообще */
  cover: Track;
};

const UNKNOWN_ARTIST = 'Без артиста';

export function groupArtists(tracks: Track[]): ArtistGroup[] {
  const map = new Map<string, ArtistGroup>();
  for (const track of tracks) {
    const name = track.artist.trim() || UNKNOWN_ARTIST;
    let group = map.get(name);
    if (!group) {
      group = { name, tracks: [], albums: [], genres: [], plays: 0, duration: 0, cover: track };
      map.set(name, group);
    }
    group.tracks.push(track);
    group.plays += track.plays;
    group.duration += track.duration;
    if (track.album && !group.albums.includes(track.album)) group.albums.push(track.album);
    if (track.genre && !group.genres.includes(track.genre)) group.genres.push(track.genre);
    if (!group.cover.cover && track.cover) group.cover = track;
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export type AlbumGroup = {
  key: string;
  album: string;
  artist: string;
  tracks: Track[];
  duration: number;
  cover: Track;
};

export function groupAlbums(tracks: Track[]): AlbumGroup[] {
  const map = new Map<string, AlbumGroup>();
  for (const track of tracks) {
    const album = track.album?.trim();
    if (!album) continue;
    const artist = track.artist.trim() || UNKNOWN_ARTIST;
    const key = `${artist}\u0000${album}`;
    let group = map.get(key);
    if (!group) {
      group = { key, album, artist, tracks: [], duration: 0, cover: track };
      map.set(key, group);
    }
    group.tracks.push(track);
    group.duration += track.duration;
    if (!group.cover.cover && track.cover) group.cover = track;
  }
  return [...map.values()].sort((a, b) => a.album.localeCompare(b.album, 'ru'));
}

export const totalDuration = (tracks: Track[]) => tracks.reduce((sum, track) => sum + track.duration, 0);

/* --------------------------------- «Моя волна» ----------------------------- */

/**
 * Настроения волны — только те, что объясняются полями трека. Анализа звука и
 * внешних рекомендаций в этой версии нет, поэтому «настроение» здесь означает
 * понятный фильтр, а не догадку о темпе или энергии.
 */
export const WAVE_MOODS = [
  { id: 'all', label: 'Всё подряд', hint: 'Любые треки библиотеки в случайном порядке.' },
  { id: 'loved', label: 'Любимое', hint: 'Треки, отмеченные сердечком.' },
  { id: 'fresh', label: 'Новое', hint: 'Добавленные за последние 30 дней.' },
  { id: 'unheard', label: 'Неоткрытое', hint: 'Треки, которые вы ещё не включали.' },
  { id: 'frequent', label: 'Частое', hint: 'Треки с тремя и более прослушиваниями.' },
  { id: 'short', label: 'Короткое', hint: 'Треки короче трёх минут.' },
  { id: 'long', label: 'Долгое', hint: 'Треки от шести минут.' },
] as const;

export type WaveMood = (typeof WAVE_MOODS)[number]['id'];

export type WaveSettings = { mood: WaveMood; genres: string[] };

export const DEFAULT_WAVE: WaveSettings = { mood: 'all', genres: [] };

export const isWaveMood = (value: string | null | undefined): value is WaveMood =>
  WAVE_MOODS.some((mood) => mood.id === value);

export const WAVE_FRESH_DAYS = 30;
export const WAVE_FREQUENT_PLAYS = 3;
export const WAVE_SHORT_SECONDS = 180;
export const WAVE_LONG_SECONDS = 360;
/** Очередь не должна расти без границ: волна — не вся библиотека. */
export const WAVE_LIMIT = 200;

export function daysSince(iso: string, now: number): number {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor((now - time) / DAY_MS));
}

export function waveMatches(track: Track, mood: WaveMood, genres: string[], now: number): boolean {
  if (genres.length && (!track.genre || !genres.includes(track.genre))) return false;
  switch (mood) {
    case 'loved':
      return track.liked;
    case 'fresh':
      return daysSince(track.createdAt, now) <= WAVE_FRESH_DAYS;
    case 'unheard':
      return track.plays === 0;
    case 'frequent':
      return track.plays >= WAVE_FREQUENT_PLAYS;
    case 'short':
      return track.duration > 0 && track.duration < WAVE_SHORT_SECONDS;
    case 'long':
      return track.duration >= WAVE_LONG_SECONDS;
    default:
      return true;
  }
}

/** Почему трек попал в волну — коротко и только по фактам. */
export function waveReason(track: Track, mood: WaveMood, now: number): string {
  switch (mood) {
    case 'loved':
      return 'отмечен сердечком';
    case 'fresh': {
      const days = daysSince(track.createdAt, now);
      if (!Number.isFinite(days)) return 'добавлен недавно';
      if (days === 0) return 'добавлен сегодня';
      return `добавлен ${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
    }
    case 'unheard':
      return 'ещё не слушали';
    case 'frequent':
      return `прослушан ${track.plays} ${plural(track.plays, 'раз', 'раза', 'раз')}`;
    case 'short':
    case 'long':
      return `длится ${formatDuration(track.duration)}`;
    default:
      return track.genre ? `жанр: ${track.genre}` : 'из вашей библиотеки';
  }
}

/** Детерминированный генератор: одна и та же настройка даёт один и тот же порядок. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleTracks(tracks: Track[], seed: number): Track[] {
  const list = [...tracks];
  const random = mulberry32(seed);
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function buildWave(tracks: Track[], settings: WaveSettings, seed: number, now = Date.now()): Track[] {
  const matched = tracks.filter((track) => waveMatches(track, settings.mood, settings.genres, now));
  return shuffleTracks(matched, seed).slice(0, WAVE_LIMIT);
}

/* ----------------------------------- поиск --------------------------------- */

export type SearchResults = {
  tracks: Track[];
  artists: ArtistGroup[];
  albums: AlbumGroup[];
};

export function searchLibrary(tracks: Track[], query: string): SearchResults {
  const needle = normalize(query);
  if (!needle) return { tracks: [], artists: [], albums: [] };
  return {
    tracks: tracks.filter((track) => trackMatches(track, needle)),
    artists: groupArtists(tracks).filter((artist) => normalize(artist.name).includes(needle)),
    albums: groupAlbums(tracks).filter((album) => normalize(`${album.album} ${album.artist}`).includes(needle)),
  };
}

export function matchesPlaylist(playlist: { name: string; description?: string | null }, query: string): boolean {
  const needle = normalize(query);
  if (!needle) return false;
  return normalize(`${playlist.name} ${playlist.description ?? ''}`).includes(needle);
}

/* ---------------------------------- адреса --------------------------------- */

export const artistHref = (name: string) => `#/artist/${encodeURIComponent(name)}`;

export function decodeRouteName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    /* ссылка испорчена — показываем как есть */
    return value;
  }
}

export const libraryHref = (params: { genre?: string | null; tab?: string | null } = {}) => {
  const query = new URLSearchParams();
  if (params.genre) query.set('genre', params.genre);
  if (params.tab) query.set('tab', params.tab);
  const tail = query.toString();
  return tail ? `#/library?${tail}` : '#/library';
};

export const waveHref = (mood: WaveMood) => `#/wave?mood=${mood}`;

/** Приветствие по местному времени — единственное, что мы знаем о человеке. */
export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Доброе утро';
  if (hour >= 12 && hour < 18) return 'Добрый день';
  if (hour >= 18 && hour < 23) return 'Добрый вечер';
  return 'Доброй ночи';
}
