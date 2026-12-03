import { useEffect, useState } from 'react';
import type { SmartPlaylist } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { SmartPlaylistForm } from '../components/SmartPlaylistForm';
import { toRules } from '../smart-form';
import { useLibrary } from '../state/library';
import { Icon, useToast } from '../ui';
import { plural } from './music';
import { Note, PlaylistCard, SmartPlaylistCard } from './shared';

/**
 * Плейлисты (ТЗ §6.5): свои коллекции и умные подборки по правилам.
 *
 * Подписок и публичных подборок у продукта нет — об этом сказано прямо, без
 * кнопок, которые ничего не делают. Приватность одна: плейлист виден только
 * владельцу, а поделиться им можно приватной ссылкой со страницы плейлиста.
 */
export function PlaylistsPage() {
  const { playlists, reload } = useLibrary();
  const { push } = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [smart, setSmart] = useState<SmartPlaylist[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Умные плейлисты живут отдельным запросом: их состав считает сервер, и в
  // снимке библиотеки (I5) их нет — офлайн-список правил ничего не даёт.
  useEffect(() => {
    if (IS_LOCAL_MODE) {
      setSmart([]);
      return;
    }
    let cancelled = false;
    api
      .smartPlaylists()
      .then((items) => {
        if (!cancelled) setSmart(items);
      })
      .catch(() => {
        if (!cancelled) setSmart([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const createSmart = async (draft: Parameters<typeof toRules>[0] & { name: string }) => {
    setBusy(true);
    setFormError(null);
    try {
      await api.createSmartPlaylist({ name: draft.name, rules: toRules(draft) });
      setFormOpen(false);
      setSmart(await api.smartPlaylists());
      push('Умный плейлист создан');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось создать плейлист');
    } finally {
      setBusy(false);
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.createPlaylist(name.trim());
      setName('');
      await reload();
      push('Плейлист создан');
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось создать плейлист', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1>Плейлисты</h1>
          <p>
            {playlists.length + (smart?.length ?? 0)}{' '}
            {plural(playlists.length + (smart?.length ?? 0), 'коллекция', 'коллекции', 'коллекций')}
          </p>
        </div>
        <form className="inline-form" onSubmit={create}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Название плейлиста"
            aria-label="Название нового плейлиста"
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !name.trim()}>
            <Icon name="plus" size={16} />
            Создать
          </button>
        </form>
      </header>

      {playlists.length === 0 && !smart?.length && !formOpen ? (
        <div className="empty">
          <div className="empty__icon">
            <Icon name="disc" size={34} />
          </div>
          <h3>Плейлистов пока нет</h3>
          <p>Соберите подборки под настроение: введите название выше или добавьте трек через меню «⋯».</p>
        </div>
      ) : (
        <div className="playlist-grid">
          {playlists.map((playlist) => (
            <PlaylistCard key={playlist.id} playlist={playlist} />
          ))}
          {smart?.map((playlist) => (
            <SmartPlaylistCard key={playlist.id} playlist={playlist} />
          ))}
        </div>
      )}

      {!IS_LOCAL_MODE && (
        <div className="panel smart-panel">
          <div className="smart-panel__head">
            <div>
              <h2>Умные плейлисты</h2>
              <p>
                Подборка по правилам: «жанр = Ambient и не слушал 30 дней». Состав пересчитывается
                сам — добавите подходящий трек, и он окажется внутри.
              </p>
            </div>
            {!formOpen && (
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setFormOpen(true)}>
                <Icon name="plus" size={15} />
                Собрать по правилам
              </button>
            )}
          </div>

          {formOpen && (
            <SmartPlaylistForm
              busy={busy}
              error={formError}
              onSubmit={(draft) => void createSmart(draft)}
              onCancel={() => {
                setFormOpen(false);
                setFormError(null);
              }}
            />
          )}

          {!formOpen && (smart?.length ?? 0) === 0 && (
            <p className="muted smart-panel__hint">
              Пока ни одного. Начните с простого: «Длительность не короче 300 секунд, сначала
              старые» — так находится то, что давно не слушали.
            </p>
          )}
        </div>
      )}

      <Note title="Подписки">
        Публичных подборок и подписок в этой версии нет. Плейлисты видны только вам; чтобы поделиться, откройте
        плейлист и нажмите «Ссылка».
      </Note>
    </section>
  );
}
