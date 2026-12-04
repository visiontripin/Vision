import { useCallback, useEffect, useRef, useState } from 'react';
import { DesktopBridge } from './components/DesktopBridge';
import { MobileNav } from './components/MobileNav';
import { QueueDrawer, PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { UploadModal } from './components/UploadModal';
import { hasOpenDialog, isEditableTarget, isSearchCommand } from './keyboard';
import { Login } from './Login';
import {
  ExternalPage,
  CrashesPage,
  PersonalPage,
} from './pages';
import { DashboardPage } from './creator/DashboardPage';
import { SharesPage } from './creator/SharesPage';
import { StatsPage } from './creator/StatsPage';
import { StudioPage } from './creator/StudioPage';
import { SettingsPage } from './supporting/SettingsPage';
import { ArtistPage } from './listener/ArtistPage';
import { DiscoverPage } from './listener/DiscoverPage';
import { LibraryPage } from './listener/LibraryPage';
import { LikedPage } from './listener/LikedPage';
import { PlaylistPage, SmartPlaylistPage } from './listener/PlaylistPage';
import { PlaylistsPage } from './listener/PlaylistsPage';
import { SearchPage } from './listener/SearchPage';
import { WavePage } from './listener/WavePage';
import { decodeRouteName } from './listener/music';
import { ShareTargetPage } from './components/ShareTargetPage';
import { UpdateBanner } from './components/UpdateBanner';
import { offlineBannerText } from './library-cache';
import { isTrackCached } from './offline';
import { syncReplicas } from './seeds';
import { AuthProvider, useAuth } from './state/auth';
import { LibraryProvider, useLibrary } from './state/library';
import { PlayerProvider, usePlayer } from './state/player';
import { WaveProvider } from './state/wave';
import { Icon } from './ui';
import { ToastProvider } from './ui';

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Root />
      </ToastProvider>
    </AuthProvider>
  );
}

function Root() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="splash">
        <span className="brand__mark brand__mark--lg">
          <Icon name="logo" size={30} />
        </span>
        <p>Vision Audio</p>
      </div>
    );
  }

  if (status === 'anon') return <Login />;

  return (
    <LibraryProvider>
      <PlayerProvider>
        <WaveProvider>
          <DesktopBridge />
          <Shell />
        </WaveProvider>
      </PlayerProvider>
    </LibraryProvider>
  );
}

/**
 * Хэш-роутер: `#/library?genre=Ambient`. `route` — путь без параметров (по нему
 * определяется активный раздел), `query` — параметры адреса.
 */
function useRoute() {
  const read = () => {
    const raw = window.location.hash.replace(/^#/, '');
    const [path, search = ''] = raw.split('?');
    return { route: path || '/', query: new URLSearchParams(search) };
  };
  const [state, setState] = useState(read);

  useEffect(() => {
    const onHash = () => {
      setState(read());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return state;
}

function Shell() {
  const { route, query } = useRoute();
  const { error, offline, reload, tracks } = useLibrary();
  const replicasSynced = useRef(false);

  /* один раз за сессию: восстановить в трекере записи об офлайн-копиях */
  useEffect(() => {
    if (replicasSynced.current || !tracks.length) return;
    replicasSynced.current = true;
    void syncReplicas(tracks, isTrackCached);
  }, [tracks]);
  const player = usePlayer();
  const { playlists } = useLibrary();
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[] | null>(null);
  const [drawerHint, setDrawerHint] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const searchRef = useRef<HTMLInputElement>(null);
  /** какую ссылку уже открыли: защита от повторного seek при перерендере */
  const openedLink = useRef<string | null>(null);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (player.current) setDrawerHint(false);
  }, [player.current]);

  /* Поиск глобальный: ушли со страницы результатов — запрос в шапке не нужен. */
  useEffect(() => {
    if (route !== '/search') setSearch('');
  }, [route]);

  /* Команда поиска: `/` или Ctrl/⌘+K переводят фокус в поле из любого места. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isSearchCommand(event) || isEditableTarget(event.target) || hasOpenDialog()) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer.files);
      if (!files.length) return;
      setDroppedFiles(files);
      setUploadOpen(true);
    };
    const onOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragover', onOver);
    return () => {
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragover', onOver);
    };
  }, []);

  const clearDroppedFiles = useCallback(() => setDroppedFiles(null), []);

  const openUpload = () => {
    setUploadOpen(true);
    if (!tracks.length) setDrawerHint(true);
  };

  const playlistMatch = /^\/playlists\/([a-f0-9]{32})$/.exec(route);
  // C7: умный плейлист — отдельный адрес, чтобы на него можно было дать ссылку
  const smartMatch = /^\/smart\/([a-f0-9]{32})$/.exec(route);
  // F5: ссылка `#/track/<id>/90` приходит из чата — открываем трек, а не главную
  const trackLinkMatch = /^\/track\/([a-f0-9]{32})(?:\/(\d+))?$/.exec(route);
  // этап D: страница артиста собирается по имени из метаданных треков
  const artistMatch = /^\/artist\/(.+)$/.exec(route);

  /**
   * F5: переход по ссылке на трек. Включаем воспроизведение ровно один раз на
   * «ссылку», иначе каждое обновление состояния возвращало бы позицию в начало.
   */
  useEffect(() => {
    if (!trackLinkMatch) return;
    const [, id, seconds] = trackLinkMatch;
    const track = tracks.find((item) => item.id === id);
    if (!track) return;
    const key = `${id}:${seconds ?? ''}`;
    if (openedLink.current === key) return;
    openedLink.current = key;
    const list = tracks.length ? tracks : undefined;
    if (seconds) player.playAt(track, list, Number(seconds));
    else player.play(track, list);
  }, [trackLinkMatch, tracks, player]);

  const content = (() => {
    if (playlistMatch) return <PlaylistPage key={playlistMatch[1]} id={playlistMatch[1]} />;
    if (smartMatch) return <SmartPlaylistPage key={smartMatch[1]} id={smartMatch[1]} />;
    if (artistMatch) return <ArtistPage key={artistMatch[1]} name={decodeRouteName(artistMatch[1])} onUpload={openUpload} />;
    // ссылка на трек: играет трек, а под ним — библиотека, где его можно найти глазами
    if (trackLinkMatch) return <LibraryPage onUpload={openUpload} />;
    if (route === '/library') {
      return <LibraryPage onUpload={openUpload} genre={query.get('genre')} tab={query.get('tab')} />;
    }
    if (route === '/wave') return <WavePage mood={query.get('mood')} onUpload={openUpload} />;
    if (route === '/search') return <SearchPage query={search} onQuery={setSearch} />;
    if (route === '/for-you') return <PersonalPage />;
    if (route === '/liked') return <LikedPage />;
    if (route === '/playlists') return <PlaylistsPage />;
    if (route === '/studio') return <StudioPage onUpload={openUpload} />;
    if (route === '/dashboard') return <DashboardPage onUpload={openUpload} />;
    if (route === '/crashes') return <CrashesPage />;
    if (route === '/stats') return <StatsPage onUpload={openUpload} />;
    if (route === '/shares') {
      return <SharesPage tracksById={new Map(tracks.map((track) => [track.id, track]))} playlists={playlists} />;
    }
    if (route === '/settings') return <SettingsPage />;
    if (route === '/external') return <ExternalPage />;
    if (route === '/share') return <ShareTargetPage />;
    return <DiscoverPage onUpload={openUpload} />;
  })();

  return (
    <div className={`app${player.current ? ' app--player' : ''}`}>
      <a
        className="skipLink"
        href="#main-content"
        onClick={(event) => {
          // хеш-роутер: меняем не адрес, а только фокус
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        К содержимому
      </a>

      <Sidebar route={route} onUpload={openUpload} />

      <main className="main" id="main-content" tabIndex={-1}>
        <header className="topbar">
          <a className="topbar__brand" href="#/" aria-label="Vision Audio">
            <span className="brand__mark">
              <Icon name="logo" size={18} />
            </span>
            <strong>Vision</strong>
          </a>

          <label className="search">
            <Icon name="search" size={17} />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                // глобальный поиск: печатать можно где угодно, результаты — на одной странице
                if (route !== '/search') window.location.hash = '#/search';
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || hasOpenDialog()) return;
                // Escape: сначала очистить запрос, потом увести фокус из поля
                if (search) setSearch('');
                else event.currentTarget.blur();
              }}
              placeholder="Поиск по трекам, артистам, жанрам"
              aria-label="Поиск"
              aria-keyshortcuts="/ Control+K"
              type="search"
            />
            {search ? (
              <button
                type="button"
                className="iconbtn"
                aria-label="Очистить поиск"
                onClick={() => {
                  setSearch('');
                  searchRef.current?.focus();
                }}
              >
                <Icon name="close" size={15} />
              </button>
            ) : (
              <kbd className="search__kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </label>

          <button type="button" className="btn btn--primary topbar__upload" onClick={openUpload}>
            <Icon name="upload" size={16} />
            <span>Загрузить</span>
          </button>
        </header>

        <MobileNav route={route} />

        {error && (
          <div className={`banner${offline ? ' banner--offline' : ''}`} role={offline ? 'status' : 'alert'}>
            <span>
              {offline
                ? offlineBannerText(offline.savedAt, Date.now(), {
                    saved: offline.saved,
                    total: offline.total,
                  })
                : error}
            </span>
            <button type="button" className="btn btn--small" onClick={() => void reload()}>
              {offline ? 'Проверить связь' : 'Повторить'}
            </button>
          </div>
        )}

        {!error && !online && (
          <div className="banner banner--offline" role="status">
            <span>
              Браузер офлайн — воспроизведение работает из сохранённых копий и локального хранилища.
            </span>
            <a className="btn btn--small" href="#/settings">
              Офлайн-память
            </a>
          </div>
        )}

        {drawerHint && !tracks.length && (
          <div className="banner banner--info">
            <span>Перетащите аудиофайлы в открывшееся окно — метаданные и волна посчитаются автоматически.</span>
            <button type="button" className="iconbtn" aria-label="Скрыть" onClick={() => setDrawerHint(false)}>
              <Icon name="close" size={15} />
            </button>
          </div>
        )}

        <div className={`content${player.current ? ' content--player' : ''}`}>{content}</div>
      </main>

      <UpdateBanner />
      <PlayerBar />
      <QueueDrawer />

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        initialFiles={droppedFiles}
        onFilesConsumed={clearDroppedFiles}
      />
    </div>
  );
}
