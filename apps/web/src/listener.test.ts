import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Track } from '@vision/shared';
import {
  artistHref,
  buildWave,
  decodeRouteName,
  DEFAULT_WAVE,
  filterTracks,
  greeting,
  groupAlbums,
  groupArtists,
  isWaveMood,
  libraryHref,
  matchesPlaylist,
  plural,
  searchLibrary,
  shuffleTracks,
  sortTracks,
  tracksCount,
  waveMatches,
  waveReason,
  WAVE_LIMIT,
} from './listener/music';
import { isRouteActive, MOBILE_PRIMARY, NAV_GROUPS } from './nav';

/**
 * Разделы слушателя (этап D, ADR-0025).
 *
 * Логика страниц — чистые функции над треками библиотеки, поэтому проверяется
 * без браузера. Договорённости разметки (маршруты, порядок слоёв CSS, честные
 * состояния без выдуманных данных) зафиксированы по исходникам: компонентных
 * тестов и визуальной проверки в проекте нет.
 */

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

const track = (patch: Partial<Track> & { id: string }): Track => ({
  title: `Трек ${patch.id}`,
  artist: 'Артист',
  album: null,
  genre: null,
  description: null,
  mime: 'audio/mpeg',
  size: 1,
  duration: 200,
  peaks: null,
  cover: false,
  plays: 0,
  liked: false,
  createdAt: iso(1),
  ...patch,
});

const root = path.resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');

/* --------------------------------- числительные ---------------------------- */

test('склонение: 1 трек, 2 трека, 5 треков, 11 треков, 21 трек', () => {
  assert.equal(plural(1, 'трек', 'трека', 'треков'), 'трек');
  assert.equal(plural(2, 'трек', 'трека', 'треков'), 'трека');
  assert.equal(plural(5, 'трек', 'трека', 'треков'), 'треков');
  assert.equal(plural(11, 'трек', 'трека', 'треков'), 'треков');
  assert.equal(plural(21, 'трек', 'трека', 'треков'), 'трек');
  assert.equal(plural(0, 'трек', 'трека', 'треков'), 'треков');
  assert.equal(tracksCount(3), '3 трека');
});

/* --------------------------------- сортировка ------------------------------- */

test('сортировка не меняет исходный список и упорядочивает по выбранному полю', () => {
  const list = [
    track({ id: 'a', title: 'Б', createdAt: iso(1), plays: 5, duration: 100 }),
    track({ id: 'b', title: 'А', createdAt: iso(3), plays: 1, duration: 300 }),
    track({ id: 'c', title: 'В', createdAt: iso(2), plays: 9, duration: 200 }),
  ];
  const snapshot = list.map((item) => item.id);

  assert.deepEqual(sortTracks(list, 'recent').map((item) => item.id), ['a', 'c', 'b']);
  assert.deepEqual(sortTracks(list, 'title').map((item) => item.id), ['b', 'a', 'c']);
  assert.deepEqual(sortTracks(list, 'plays').map((item) => item.id), ['c', 'a', 'b']);
  assert.deepEqual(sortTracks(list, 'duration').map((item) => item.id), ['b', 'c', 'a']);
  assert.deepEqual(list.map((item) => item.id), snapshot, 'исходный массив не тронут');
});

test('фильтр: жанр и поиск по названию, артисту, альбому, жанру', () => {
  const list = [
    track({ id: 'a', title: 'Ночь', artist: 'Кино', genre: 'Рок' }),
    track({ id: 'b', title: 'День', artist: 'Аквариум', album: 'Равноденствие', genre: 'Рок' }),
    track({ id: 'c', title: 'Утро', artist: 'Кино', genre: 'Поп' }),
  ];

  assert.deepEqual(filterTracks(list, '', 'Рок', 'recent').map((item) => item.id), ['a', 'b']);
  assert.deepEqual(filterTracks(list, 'кино', null, 'recent').map((item) => item.id), ['a', 'c']);
  assert.deepEqual(filterTracks(list, 'равноден', null, 'recent').map((item) => item.id), ['b']);
  assert.deepEqual(filterTracks(list, 'поп', null, 'recent').map((item) => item.id), ['c']);
  assert.equal(filterTracks(list, 'нет такого', null, 'recent').length, 0);
});

/* --------------------------------- группировка ------------------------------ */

test('артисты: группировка по строке, уникальные альбомы и жанры, обложка с картинкой', () => {
  const groups = groupArtists([
    track({ id: 'a', artist: ' Кино ', album: 'Группа крови', genre: 'Рок', plays: 2, duration: 100 }),
    track({ id: 'b', artist: 'Кино', album: 'Группа крови', genre: 'Рок', cover: true, plays: 3, duration: 150 }),
    track({ id: 'c', artist: 'Аквариум', genre: 'Рок', plays: 1, duration: 200 }),
    track({ id: 'd', artist: '', plays: 0, duration: 50 }),
  ]);

  assert.deepEqual(groups.map((group) => group.name), ['Аквариум', 'Без артиста', 'Кино']);
  const kino = groups.find((group) => group.name === 'Кино')!;
  assert.equal(kino.tracks.length, 2);
  assert.deepEqual(kino.albums, ['Группа крови']);
  assert.deepEqual(kino.genres, ['Рок']);
  assert.equal(kino.plays, 5);
  assert.equal(kino.duration, 250);
  assert.equal(kino.cover.id, 'b', 'обложка — трек с настоящей картинкой');
});

test('альбомы: только треки с альбомом, ключ — артист и название', () => {
  const albums = groupAlbums([
    track({ id: 'a', artist: 'Кино', album: 'Группа крови', duration: 100 }),
    track({ id: 'b', artist: 'Кино', album: 'Группа крови', duration: 120 }),
    track({ id: 'c', artist: 'Другой', album: 'Группа крови', duration: 90 }),
    track({ id: 'd', artist: 'Кино', album: '  ', duration: 90 }),
    track({ id: 'e', artist: 'Кино', album: null, duration: 90 }),
  ]);

  assert.equal(albums.length, 2, 'одинаковое название у разных артистов — разные альбомы');
  const kino = albums.find((album) => album.artist === 'Кино')!;
  assert.equal(kino.tracks.length, 2);
  assert.equal(kino.duration, 220);
});

/* ----------------------------------- волна ---------------------------------- */

test('волна: настроения — фильтры по реальным полям трека', () => {
  const loved = track({ id: 'loved', liked: true, plays: 1 });
  const fresh = track({ id: 'fresh', createdAt: iso(3) });
  const old = track({ id: 'old', createdAt: iso(31) });
  const unheard = track({ id: 'unheard', plays: 0 });
  const frequent = track({ id: 'frequent', plays: 3 });
  const short = track({ id: 'short', duration: 179 });
  const long = track({ id: 'long', duration: 360 });
  const all = [loved, fresh, old, unheard, frequent, short, long];
  const ids = (mood: Parameters<typeof waveMatches>[1]) =>
    all.filter((item) => waveMatches(item, mood, [], NOW)).map((item) => item.id);

  assert.deepEqual(ids('all'), all.map((item) => item.id));
  assert.deepEqual(ids('loved'), ['loved']);
  assert.deepEqual(ids('fresh'), ['loved', 'fresh', 'unheard', 'frequent', 'short', 'long'], '31 день назад — уже не «новое»');
  assert.deepEqual(ids('unheard'), ['fresh', 'old', 'unheard', 'short', 'long']);
  assert.deepEqual(ids('frequent'), ['frequent']);
  assert.deepEqual(ids('short'), ['short']);
  assert.deepEqual(ids('long'), ['long']);
});

test('волна: жанры сужают поток, пустой результат — честный', () => {
  const list = [
    track({ id: 'a', genre: 'Рок' }),
    track({ id: 'b', genre: 'Поп' }),
    track({ id: 'c', genre: null }),
  ];
  assert.deepEqual(buildWave(list, { mood: 'all', genres: ['Рок', 'Поп'] }, 1, NOW).map((item) => item.id).sort(), ['a', 'b']);
  assert.equal(buildWave(list, { mood: 'all', genres: ['Джаз'] }, 1, NOW).length, 0);
  assert.equal(buildWave(list, { mood: 'loved', genres: [] }, 1, NOW).length, 0);
});

test('волна: порядок детерминирован по зерну и ограничен длиной очереди', () => {
  const list = Array.from({ length: 12 }, (_, index) => track({ id: `t${index}` }));
  const first = buildWave(list, DEFAULT_WAVE, 7, NOW).map((item) => item.id);
  const again = buildWave(list, DEFAULT_WAVE, 7, NOW).map((item) => item.id);
  const other = buildWave(list, DEFAULT_WAVE, 8, NOW).map((item) => item.id);

  assert.deepEqual(first, again, 'одно зерно — один порядок');
  assert.notDeepEqual(first, other, 'другое зерно — другой порядок');
  assert.deepEqual([...first].sort(), list.map((item) => item.id).sort(), 'все треки на месте');
  assert.equal(shuffleTracks(list, 3).length, list.length);

  const many = Array.from({ length: WAVE_LIMIT + 25 }, (_, index) => track({ id: `m${index}` }));
  assert.equal(buildWave(many, DEFAULT_WAVE, 1, NOW).length, WAVE_LIMIT);
});

test('волна: у каждой строки есть объяснение по фактам', () => {
  assert.equal(waveReason(track({ id: 'a', liked: true }), 'loved', NOW), 'отмечен сердечком');
  assert.equal(waveReason(track({ id: 'b', createdAt: iso(0) }), 'fresh', NOW), 'добавлен сегодня');
  assert.equal(waveReason(track({ id: 'c', createdAt: iso(2) }), 'fresh', NOW), 'добавлен 2 дня назад');
  assert.equal(waveReason(track({ id: 'd', createdAt: iso(5) }), 'fresh', NOW), 'добавлен 5 дней назад');
  assert.equal(waveReason(track({ id: 'e' }), 'unheard', NOW), 'ещё не слушали');
  assert.equal(waveReason(track({ id: 'f', plays: 3 }), 'frequent', NOW), 'прослушан 3 раза');
  assert.equal(waveReason(track({ id: 'g', plays: 5 }), 'frequent', NOW), 'прослушан 5 раз');
  assert.equal(waveReason(track({ id: 'h', duration: 125 }), 'short', NOW), 'длится 2:05');
  assert.equal(waveReason(track({ id: 'i', genre: 'Рок' }), 'all', NOW), 'жанр: Рок');
  assert.equal(waveReason(track({ id: 'j' }), 'all', NOW), 'из вашей библиотеки');
  assert.equal(isWaveMood('loved'), true);
  assert.equal(isWaveMood('романтика'), false);
  assert.equal(isWaveMood(null), false);
});

/* ----------------------------------- поиск ---------------------------------- */

test('поиск: треки, артисты и альбомы по одному запросу', () => {
  const list = [
    track({ id: 'a', title: 'Ночь', artist: 'Кино', album: 'Группа крови', genre: 'Рок' }),
    track({ id: 'b', title: 'День', artist: 'Аквариум', album: 'Равноденствие', genre: 'Рок' }),
    track({ id: 'c', title: 'Утро', artist: 'Кино', genre: 'Поп' }),
  ];

  const kino = searchLibrary(list, 'КИНО');
  assert.deepEqual(kino.tracks.map((item) => item.id), ['a', 'c']);
  assert.deepEqual(kino.artists.map((artist) => artist.name), ['Кино']);
  assert.deepEqual(kino.albums.map((album) => album.album), ['Группа крови']);

  const rock = searchLibrary(list, 'рок');
  assert.equal(rock.tracks.length, 2);
  assert.equal(rock.artists.length, 0, 'жанр не делает артистом');

  assert.deepEqual(searchLibrary(list, '   '), { tracks: [], artists: [], albums: [] });
  assert.equal(matchesPlaylist({ name: 'Для дороги', description: 'быстрые' }, 'дорог'), true);
  assert.equal(matchesPlaylist({ name: 'Для дороги' }, 'быстр'), false);
  assert.equal(matchesPlaylist({ name: 'Для дороги' }, ''), false);
});

/* ---------------------------------- адреса ---------------------------------- */

test('адреса: имя артиста переживает кириллицу, пробелы и испорченную ссылку', () => {
  const name = 'Кино / Аквариум';
  assert.equal(decodeRouteName(artistHref(name).slice('#/artist/'.length)), name);
  assert.equal(decodeRouteName('%E0%A4%A'), '%E0%A4%A', 'битая ссылка не роняет страницу');
  assert.equal(libraryHref(), '#/library');
  assert.equal(libraryHref({ genre: 'Рок' }), '#/library?genre=%D0%A0%D0%BE%D0%BA');
  assert.equal(libraryHref({ tab: 'artists' }), '#/library?tab=artists');
});

test('приветствие зависит от местного часа', () => {
  assert.equal(greeting(5), 'Доброе утро');
  assert.equal(greeting(11), 'Доброе утро');
  assert.equal(greeting(12), 'Добрый день');
  assert.equal(greeting(18), 'Добрый вечер');
  assert.equal(greeting(23), 'Доброй ночи');
  assert.equal(greeting(4), 'Доброй ночи');
});

/* ------------------------------ договорённости ------------------------------ */

test('навигация: обзор, волна и библиотека — разные разделы', () => {
  const items = NAV_GROUPS.flatMap((group) => group.items);
  const hrefs = items.map((item) => item.href);

  for (const href of ['#/', '#/wave', '#/library', '#/liked', '#/playlists', '#/for-you']) {
    assert.ok(hrefs.includes(href), `${href} есть в навигации`);
  }
  assert.equal(new Set(hrefs).size, hrefs.length, 'ссылки не повторяются');
  assert.equal(new Set(items.map((item) => item.label)).size, items.length, 'подписи не повторяются');
  for (const href of MOBILE_PRIMARY) assert.ok(hrefs.includes(href), `${href} есть в группах`);
  assert.equal(MOBILE_PRIMARY.length, 4);
  // библиотека больше не главная: `#/` — обзор
  assert.equal(isRouteActive('#/', '/library'), false);
  assert.equal(isRouteActive('#/library', '/library'), true);
  assert.equal(isRouteActive('#/wave', '/wave'), true);
  for (const icon of items.map((item) => item.icon)) {
    assert.match(read('src/ui.tsx'), new RegExp(`\\n  ${icon}:`), `иконка ${icon} объявлена в ui.tsx`);
  }
});

test('маршруты этапа D подключены в App.tsx', () => {
  const source = read('src/App.tsx');

  for (const page of ['DiscoverPage', 'WavePage', 'LibraryPage', 'LikedPage', 'SearchPage', 'ArtistPage', 'PlaylistPage']) {
    assert.match(source, new RegExp(`<${page}\\b`), `${page} рендерится`);
  }
  assert.match(source, /route === '\/library'/, 'у библиотеки свой адрес');
  assert.match(source, /route === '\/wave'/, 'у волны свой адрес');
  assert.match(source, /route === '\/search'/, 'у поиска свой адрес');
  assert.match(source, /\\\/artist\\\/\(\.\+\)/, 'страница артиста разбирается из адреса');
  assert.match(source, /route !== '\/search'\) window\.location\.hash = '#\/search'/, 'поиск из шапки глобальный');
  assert.match(source, /<WaveProvider>/, 'волна доступна любой странице');
});

test('слои CSS подключены в порядке: база → компоненты → оболочка → разделы', () => {
  const main = read('src/main.tsx');
  const base = main.indexOf("'./styles.css'");
  const components = main.indexOf("'./styles/components.css'");
  const shell = main.indexOf("'./styles/shell.css'");
  const listener = main.indexOf("'./styles/listener.css'");

  assert.ok(base !== -1 && components > base && shell > components && listener > shell);

  const css = read('src/styles/listener.css');
  assert.match(css, /@media \(max-width: 1099px\)/, 'планшет: до 1099 px');
  assert.match(css, /@media \(max-width: 719px\)/, 'телефон: до 719 px');
  assert.match(css, /repeat\(2, minmax\(0, 1fr\)\)/, 'на телефоне обложки в две колонки');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'движение можно выключить');
  // длительности движения — из токенов, цвет акцента не зашит
  for (const selector of ['.tile', '.wave-row', '.section__link', '.filter']) {
    const start = css.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `нет правила ${selector}`);
    assert.match(css.slice(start, css.indexOf('}', start)), /var\(--motion-/, `${selector}: длительность — токен`);
  }
  assert.doesNotMatch(css, /#ff5a1f|#ff6338/i, 'цвет акцента берётся из токенов');
});

test('страницы слушателя вынесены из pages.tsx, мёртвых ссылок на главную нет', () => {
  const pages = read('src/pages.tsx');
  for (const moved of ['LibraryPage', 'LikedPage', 'PlaylistsPage', 'PlaylistPage', 'SmartPlaylistPage']) {
    assert.doesNotMatch(pages, new RegExp(`export function ${moved}\\b`), `${moved} живёт в listener/`);
  }
  for (const file of ['DiscoverPage', 'WavePage', 'LibraryPage', 'LikedPage', 'PlaylistsPage', 'PlaylistPage', 'SearchPage', 'ArtistPage']) {
    const source = read(`src/listener/${file}.tsx`);
    assert.doesNotMatch(source, /href="#\/"(\s|>)/, `${file}: ссылка на главную не выдаётся за библиотеку`);
  }
});

test('волна и поиск не подменяют данные: без библиотеки — пустое состояние', () => {
  const wave = read('src/listener/WavePage.tsx');
  const search = read('src/listener/SearchPage.tsx');
  const discover = read('src/listener/DiscoverPage.tsx');
  const artist = read('src/listener/ArtistPage.tsx');
  const playlists = read('src/listener/PlaylistsPage.tsx');

  assert.match(wave, /Волне не из чего собираться/, 'волна честно говорит о пустой библиотеке');
  assert.match(wave, /По этим настройкам ничего не нашлось/, 'и о пустом результате фильтра');
  assert.match(wave, /внешних рекомендаций/i, 'и о том, что рекомендаций нет');
  assert.match(search, /Ничего не нашлось/, 'у поиска есть пустое состояние');
  assert.match(search, /Серверный поиск недоступен/, 'и состояние ошибки сервера');
  assert.match(discover, /Редакционных подборок и публичного каталога в этой версии нет/, 'обзор не выдумывает каталог');
  assert.match(artist, /подписки на артиста здесь нет/, 'профиль артиста не выдумывает подписку');
  assert.match(playlists, /Публичных подборок и подписок в этой версии нет/, 'плейлисты не выдумывают подписки');
  for (const source of [wave, search, discover, artist, playlists]) {
    assert.doesNotMatch(source, /lorem|placeholder\.com|picsum|unsplash/i, 'нет демонстрационных данных');
  }
});
