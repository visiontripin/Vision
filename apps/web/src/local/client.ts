import type {
  BlobSeed,
  DownloadTarget,
  ExternalTrack,
  HistoryEntry,
  ImportResult,
  MediaMap,
  Playlist,
  SeedStats,
  Stats,
  Track,
  TrackQuery,
  TrackerStats,
  UploadMeta,
  VisionClient,
} from '@vision/shared';

/**
 * Локальный (client-side) клиент: вся библиотека живёт в IndexedDB браузера.
 * Позволяет открывать Vision Audio как статический сайт (GitHub Pages) без API.
 * Контракт повторяет HTTP-клиент из @vision/shared, поэтому UI не знает разницы.
 */

const DB_NAME = 'vision-audio-local';
const DB_VERSION = 1;
const LOCAL_TOKEN = 'local';
const VERSION = '0.11.0-local';

type StoredTrack = Track & { blob: Blob };
type StoredPlaylist = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  trackIds: string[];
};

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const completed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('IndexedDB недоступен'));
  });
}

const newId = () => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
};

const cloneTrack = (track: StoredTrack): Track => {
  const { blob: _blob, ...rest } = track;
  return { ...rest };
};

export class LocalClient {
  baseUrl = '';
  private opening: Promise<void> | null = null;
  private db!: IDBDatabase;
  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private coverUrls = new Map<string, string>();
  private trackStore: StoredTrack[] = [];
  private playlistStore: StoredPlaylist[] = [];

  /* ------------------------- совместимость с HTTP-клиентом ------------------------ */

  getToken() {
    return LOCAL_TOKEN;
  }

  setToken() {
    /* локальному режиму токен не нужен */
  }

  setBaseUrl() {
    /* no-op */
  }

  async login(_password?: string) {
    await this.init();
    return { token: LOCAL_TOKEN, expiresAt: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString() };
  }

  async me() {
    await this.init();
    return { ok: true, role: 'owner', version: VERSION };
  }

  /* ---------------------------------- загрузка ---------------------------------- */

  private async init() {
    if (!this.opening) this.opening = this.load();
    await this.opening;
  }

  private async load() {
    this.db = await openDb();
    const [tracks, playlists] = await Promise.all([
      request(this.db.transaction('tracks', 'readonly').objectStore('tracks').getAll() as IDBRequest<StoredTrack[]>),
      request(
        this.db.transaction('playlists', 'readonly').objectStore('playlists').getAll() as IDBRequest<StoredPlaylist[]>
      ),
    ]);

    this.trackStore = tracks;
    this.playlistStore = playlists;

    for (const track of this.trackStore) {
      if (!this.blobs.has(track.id)) {
        this.blobs.set(track.id, track.blob);
        this.urls.set(track.id, URL.createObjectURL(track.blob));
        const withCover = track as StoredTrack & { coverBlob?: Blob | null };
        if (withCover.coverBlob) {
          this.coverUrls.set(track.id, URL.createObjectURL(withCover.coverBlob));
        }
      }
    }
  }

  private async putTrack(track: StoredTrack) {
    const tx = this.db.transaction('tracks', 'readwrite');
    tx.objectStore('tracks').put(track);
    await completed(tx);
  }

  private async putPlaylist(playlist: StoredPlaylist) {
    const tx = this.db.transaction('playlists', 'readwrite');
    tx.objectStore('playlists').put(playlist);
    await completed(tx);
  }

  private findTrack(id: string) {
    return this.trackStore.find((track) => track.id === id) ?? null;
  }

  private filterTracks(query: TrackQuery = {}) {
    const needle = query.q?.trim().toLowerCase() ?? '';
    const result = this.trackStore.filter((track) => {
      if (query.liked && !track.liked) return false;
      if (query.genre && track.genre !== query.genre) return false;
      if (!needle) return true;
      return `${track.title} ${track.artist} ${track.album ?? ''} ${track.genre ?? ''}`
        .toLowerCase()
        .includes(needle);
    });

    const sorted = [...result];
    switch (query.sort) {
      case 'title':
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
        break;
      case 'plays':
        sorted.sort((a, b) => b.plays - a.plays);
        break;
      case 'duration':
        sorted.sort((a, b) => b.duration - a.duration);
        break;
      case 'oldest':
        sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        break;
      default:
        sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const limit = query.limit ?? 2000;
    return sorted.slice(0, limit).map(cloneTrack);
  }

  /* ----------------------------------- треки ----------------------------------- */

  async tracks(query: TrackQuery = {}) {
    await this.init();
    const result = this.filterTracks(query);
    // peaks в списке тоже полезны: волна в плеере рисуется сразу
    return result;
  }

  async track(id: string) {
    await this.init();
    const found = this.findTrack(id);
    if (!found) throw new Error('Трек не найден');
    return cloneTrack(found);
  }

  async updateTrack(
    id: string,
    patch: Partial<Pick<Track, 'title' | 'artist' | 'album' | 'genre' | 'description' | 'liked'>> & {
      coverBlob?: Blob | null;
    }
  ) {
    await this.init();
    const found = this.findTrack(id);
    if (!found) throw new Error('Трек не найден');
    const next: StoredTrack & { coverBlob?: Blob | null } = { ...found, ...patch };
    if (patch.coverBlob !== undefined) {
      next.coverBlob = patch.coverBlob;
      next.cover = Boolean(patch.coverBlob);
      const prevUrl = this.coverUrls.get(id);
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      if (patch.coverBlob) {
        this.coverUrls.set(id, URL.createObjectURL(patch.coverBlob));
      } else {
        this.coverUrls.delete(id);
      }
    }
    await this.putTrack(next);
    this.trackStore = this.trackStore.map((track) => (track.id === id ? next : track));
    return cloneTrack(next);
  }

  async setLiked(id: string, liked: boolean) {
    return this.updateTrack(id, { liked });
  }

  async deleteTrack(id: string) {
    await this.init();
    const tx = this.db.transaction(['tracks', 'playlists'], 'readwrite');
    tx.objectStore('tracks').delete(id);
    for (const playlist of this.playlistStore) {
      if (playlist.trackIds.includes(id)) {
        const next = { ...playlist, trackIds: playlist.trackIds.filter((trackId) => trackId !== id) };
        tx.objectStore('playlists').put(next);
        this.playlistStore = this.playlistStore.map((item) => (item.id === next.id ? next : item));
      }
    }
    await completed(tx);
    this.trackStore = this.trackStore.filter((task) => task.id !== id);
    const url = this.urls.get(id);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(id);
    this.blobs.delete(id);
  }

  async registerPlay(id: string) {
    await this.init();
    const found = this.findTrack(id);
    if (!found) return;
    const next = { ...found, plays: found.plays + 1 };
    await this.putTrack(next);
    this.trackStore = this.trackStore.map((track) => (track.id === id ? next : track));
  }

  streamUrl(id: string) {
    return this.urls.get(id) ?? '';
  }

  coverUrl(id: string) {
    return this.coverUrls.get(id) ?? '';
  }

  /** Локальный режим: URL-объекты живут столько же, сколько вкладка. */
  async media(ids: string[]): Promise<MediaMap> {
    await this.init();
    const items: MediaMap['items'] = {};
    for (const id of ids) {
      const url = this.urls.get(id);
      if (url) {
        items[id] = {
          stream: url,
          cover: this.coverUrls.get(id) ?? null,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        };
      }
    }
    return { ttlMs: 86400000, items };
  }

  /* --------- трекер реплик: в локальном режиме его нет ---------
     Вся библиотека уже в IndexedDB, поэтому «источники» не нужны: интерфейс
     получает пустые значения и просто не показывает значки распределённого
     хранилища. Так Pages-версия остаётся работоспособной без сервера. */

  async tracker(): Promise<TrackerStats> {
    const tracks = await this.tracks({ limit: 2000 });
    return {
      mode: 'local',
      seedEnabled: false,
      deviceId: 'browser-local',
      publicUrl: null,
      seedDir: 'indexeddb',
      ttlMs: 0,
      blobs: tracks.length,
      seeds: 0,
      replicas: 0,
      servableBlobs: 0,
      localBlobs: tracks.length,
      noSource: 0,
    };
  }

  async blob(hash: string) {
    return {
      blob: { hash, bytes: 0, mime: 'application/octet-stream', createdAt: new Date().toISOString() },
      local: true,
      seeds: [] as BlobSeed[],
      stats: { servable: 1, replicas: 0, devices: 1, kinds: { browser: 1 } } as SeedStats,
    };
  }

  async blobSeeds(hash: string) {
    return {
      hash,
      ttlMs: 0,
      stats: { servable: 1, replicas: 0, devices: 1, kinds: { browser: 1 } } as SeedStats,
      local: true,
      seeds: [] as BlobSeed[],
    };
  }

  async announceSeed(seed: { hash: string; deviceId?: string; kind?: string; baseUrl?: string | null }) {
    return {
      hash: seed.hash,
      deviceId: seed.deviceId ?? 'browser-local',
      kind: seed.kind ?? 'browser',
      baseUrl: null,
      servable: false,
      onlineAt: new Date().toISOString(),
      ageMs: 0,
      stats: { servable: 1, replicas: 0, devices: 1, kinds: { browser: 1 } } as SeedStats,
    };
  }

  async withdrawSeed(): Promise<void> {
    /* в локальном режиме реестра нет */
  }

  async replicateBlob(_hash: string) {
    return {
      ok: true,
      already: true,
      stats: { servable: 1, replicas: 0, devices: 1, kinds: { browser: 1 } } as SeedStats,
    };
  }

  async downloadTarget(id: string): Promise<DownloadTarget> {
    const map = await this.media([id]);
    const item = map.items[id];
    if (!item?.stream) throw new Error('Файл ещё не готов.');
    return { url: item.stream, local: true, seed: null, hash: '' };
  }

  async tracksPage(query: TrackQuery = {}) {
    const items = await this.tracks(query);
    return { items, total: items.length };
  }

  async listen(_id: string, _payload: { position: number; duration?: number; completed?: boolean }) {
    /* прогресс в локальном режиме хранит сам плеер в localStorage */
  }

  async history(_limit = 12): Promise<HistoryEntry[]> {
    return [];
  }

  async clearHistory() {
    /* noop */
  }

  async external(): Promise<ExternalTrack[]> {
    /* в статической версии внешних ссылок нет — раздел отключён в UI */
    return [];
  }

  async importExternal(): Promise<ImportResult> {
    throw new Error('Импорт ссылок доступен только при запуске с сервером.');
  }

  async updateExternal(_id: string, _note: string | null): Promise<ExternalTrack> {
    throw new Error('Импорт ссылок доступен только при запуске с сервером.');
  }

  async deleteExternal(): Promise<void> {
    /* noop */
  }

  async uploadCover(id: string, coverBlob: Blob): Promise<void> {
    await this.updateTrack(id, { coverBlob });
  }

  async uploadTrack(blob: Blob, meta: UploadMeta & { coverBlob?: Blob | null }, onProgress?: (percent: number) => void) {
    await this.init();

    const id = newId();
    const peaks = Array.isArray(meta.peaks) ? meta.peaks.map((value) => Math.max(0, Math.min(1, Number(value) || 0))) : null;
    const coverBlob = meta.coverBlob ?? null;

    const track: StoredTrack & { coverBlob?: Blob | null } = {
      id,
      title: meta.title?.trim() || meta.filename?.replace(/\.[a-z0-9]+$/i, '') || 'Без названия',
      artist: meta.artist?.trim() || 'Unknown',
      album: meta.album?.trim() || null,
      genre: meta.genre?.trim() || null,
      description: meta.description?.trim() || null,
      mime: blob.type || 'audio/mpeg',
      size: blob.size,
      duration: Number(meta.duration) || 0,
      peaks,
      cover: Boolean(coverBlob),
      coverBlob,
      plays: 0,
      liked: false,
      createdAt: new Date().toISOString(),
      blob,
    };

    onProgress?.(35);
    await this.putTrack(track);
    onProgress?.(100);

    this.trackStore = [...this.trackStore, track];
    this.blobs.set(id, blob);
    this.urls.set(id, URL.createObjectURL(blob));
    if (coverBlob) {
      this.coverUrls.set(id, URL.createObjectURL(coverBlob));
    }

    return cloneTrack(track);
  }

  /* -------------------------------- плейлисты -------------------------------- */

  private toPlaylist(playlist: StoredPlaylist): Playlist {
    const tracks = playlist.trackIds
      .map((trackId) => this.findTrack(trackId))
      .filter((track): track is StoredTrack => Boolean(track));
    return {
      id: playlist.id,
      name: playlist.name,
      description: playlist.description,
      createdAt: playlist.createdAt,
      trackCount: tracks.length,
      duration: tracks.reduce((sum, track) => sum + track.duration, 0),
    };
  }

  async playlists() {
    await this.init();
    return [...this.playlistStore]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((playlist) => this.toPlaylist(playlist));
  }

  async createPlaylist(name: string, description?: string) {
    await this.init();
    const clean = name.trim();
    if (!clean) throw new Error('Нужно название плейлиста');
    const playlist: StoredPlaylist = {
      id: newId(),
      name: clean,
      description: description?.trim() || null,
      createdAt: new Date().toISOString(),
      trackIds: [],
    };
    await this.putPlaylist(playlist);
    this.playlistStore = [...this.playlistStore, playlist];
    return this.toPlaylist(playlist);
  }

  async updatePlaylist(id: string, patch: { name?: string; description?: string }) {
    await this.init();
    const found = this.playlistStore.find((playlist) => playlist.id === id);
    if (!found) throw new Error('Плейлист не найден');
    const next: StoredPlaylist = {
      ...found,
      name: patch.name?.trim() || found.name,
      description: patch.description !== undefined ? patch.description : found.description,
    };
    await this.putPlaylist(next);
    this.playlistStore = this.playlistStore.map((playlist) => (playlist.id === id ? next : playlist));
    return this.toPlaylist(next);
  }

  async deletePlaylist(id: string) {
    await this.init();
    const tx = this.db.transaction('playlists', 'readwrite');
    tx.objectStore('playlists').delete(id);
    await completed(tx);
    this.playlistStore = this.playlistStore.filter((playlist) => playlist.id !== id);
  }

  async playlistTracks(id: string) {
    await this.init();
    const playlist = this.playlistStore.find((item) => item.id === id);
    if (!playlist) return [];
    return playlist.trackIds
      .map((trackId) => this.findTrack(trackId))
      .filter((track): track is StoredTrack => Boolean(track))
      .map(cloneTrack);
  }

  async addToPlaylist(playlistId: string, trackId: string) {
    await this.init();
    const playlist = this.playlistStore.find((item) => item.id === playlistId);
    if (!playlist) throw new Error('Плейлист не найден');
    if (!this.findTrack(trackId)) throw new Error('Трек не найден');
    if (playlist.trackIds.includes(trackId)) return;
    const next = { ...playlist, trackIds: [...playlist.trackIds, trackId] };
    await this.putPlaylist(next);
    this.playlistStore = this.playlistStore.map((item) => (item.id === playlistId ? next : item));
  }

  async removeFromPlaylist(playlistId: string, trackId: string) {
    await this.init();
    const playlist = this.playlistStore.find((item) => item.id === playlistId);
    if (!playlist) return;
    const next = { ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) };
    await this.putPlaylist(next);
    this.playlistStore = this.playlistStore.map((item) => (item.id === playlistId ? next : item));
  }

  /* --------------------------------- статистика --------------------------------- */

  async stats(): Promise<Stats> {
    await this.init();
    const genres = new Map<string, number>();
    for (const track of this.trackStore) {
      if (track.genre) genres.set(track.genre, (genres.get(track.genre) ?? 0) + 1);
    }

    return {
      tracks: this.trackStore.length,
      plays: this.trackStore.reduce((sum, track) => sum + track.plays, 0),
      duration: this.trackStore.reduce((sum, track) => sum + track.duration, 0),
      liked: this.trackStore.filter((track) => track.liked).length,
      playlists: this.playlistStore.length,
      bytes: this.trackStore.reduce((sum, track) => sum + (track.size || 0), 0),
      diskFreeMb: null,
      version: VERSION,
      genres: [...genres.entries()]
        .map(([genre, count]) => ({ genre, count }))
        .sort((a, b) => b.count - a.count),
    };
  }
}

export type { VisionClient };
