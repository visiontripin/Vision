import { useCallback, useEffect, useMemo, useState } from 'react';
import { embedCode, oembedUrl, type Playlist, type Share, type ShareWithToken, type Track } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { ShareModal } from '../components/ShareModal';
import { canNativeShare } from '../deep-link';
import {
  filterShares,
  formatRelativeTime,
  isDeadShare,
  shareStateLabel,
  summarizeShares,
  type ShareFilter,
} from './metrics';
import { plural } from '../listener/music';
import { EmptyState, FilterField, Note } from '../listener/shared';
import { useLibrary } from '../state/library';
import { Cover, Icon, useToast } from '../ui';

const TTL_OPTIONS: { value: string; label: string }[] = [
  { value: '1h', label: '1 час' },
  { value: '24h', label: 'Сутки' },
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
  { value: 'forever', label: 'Бессрочно' },
];

const FILTERS: { id: ShareFilter; label: string }[] = [
  { id: 'active', label: 'Активные' },
  { id: 'all', label: 'Все' },
  { id: 'tracks', label: 'Треки' },
  { id: 'playlists', label: 'Плейлисты' },
  { id: 'inactive', label: 'Отозванные и истёкшие' },
];

/**
 * Приватные ссылки автора / владельца (этап E, ТЗ §6.11).
 *
 * Токен ссылки выдаётся сервером один раз (в БД хранится только sha256): поэтому
 * здесь можно создать новую ссылку с настройкой срока жизни и лимита открытий,
 * сразу скопировать её или встраиваемый виджет, а для существующей ссылки —
 * перевыпустить токен, отозвать доступ, удалить запись или открыть комментарии
 * гостей к секундам.
 */
export function SharesPage({
  tracksById,
  playlists,
}: {
  tracksById: Map<string, Track>;
  playlists: Playlist[];
}) {
  const { tracks } = useLibrary();
  const { push } = useToast();
  const [shares, setShares] = useState<Share[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<ShareFilter>('active');
  const [query, setQuery] = useState('');

  /* Форма создания новой ссылки прямо в разделе. */
  const [createOpen, setCreateOpen] = useState(false);
  const [targetKind, setTargetKind] = useState<'track' | 'playlist'>('track');
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [ttl, setTtl] = useState('7d');
  const [maxPlays, setMaxPlays] = useState('');
  const [fresh, setFresh] = useState<ShareWithToken | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);

  /* Детальное окно ссылки для комментариев к секундам. */
  const [modalTarget, setModalTarget] = useState<
    { kind: 'track'; track: Track } | { kind: 'playlist'; id: string; name: string; cover?: Track | null } | null
  >(null);

  const load = useCallback(async () => {
    try {
      setFailed(null);
      setShares(await api.shares({ includeRevoked: true }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось получить ссылки';
      setFailed(message);
      setShares([]);
    }
  }, []);

  useEffect(() => {
    if (IS_LOCAL_MODE) {
      setShares([]);
      return;
    }
    void load();
  }, [load]);

  /* Подставляем первый доступный элемент при смене вида цели. */
  useEffect(() => {
    if (targetKind === 'track') {
      if (!tracks.some((track) => track.id === targetId)) setTargetId(tracks[0]?.id ?? '');
    } else if (!playlists.some((playlist) => playlist.id === targetId)) {
      setTargetId(playlists[0]?.id ?? '');
    }
  }, [targetKind, tracks, playlists, targetId]);

  const copy = async (value: string, okText = 'Ссылка скопирована') => {
    try {
      await navigator.clipboard.writeText(value);
      push(okText);
    } catch {
      push('Не удалось скопировать — выделите адрес вручную', 'error');
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!targetId || busy) return;
    setBusy('create');
    try {
      const created = await api.createShare({
        targetKind,
        targetId,
        title: title.trim() || null,
        ttl,
        maxPlays: maxPlays.trim() ? Number(maxPlays) : null,
      });
      setFresh(created);
      setShowEmbed(false);
      setTitle('');
      setMaxPlays('');
      setCreateOpen(false);
      await load();
      void copy(created.url);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось создать ссылку', 'error');
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (share: Share) => {
    setBusy(share.id);
    try {
      await api.deleteShare(share.id);
      if (fresh?.id === share.id) setFresh(null);
      push('Ссылка отозвана');
      await load();
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось отозвать', 'error');
    } finally {
      setBusy(null);
    }
  };

  const purge = async (share: Share) => {
    if (!window.confirm('Удалить запись об этой неактивной ссылке из журнала?')) return;
    setBusy(share.id);
    try {
      await api.deleteShare(share.id, true);
      if (fresh?.id === share.id) setFresh(null);
      push('Запись удалена');
      await load();
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось удалить запись', 'error');
    } finally {
      setBusy(null);
    }
  };

  const rotate = async (share: Share) => {
    setBusy(share.id);
    try {
      const next = await api.rotateShare(share.id);
      setFresh(next);
      setShowEmbed(false);
      await load();
      void copy(next.url, 'Новая ссылка скопирована, старая отозвана');
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось перевыпустить', 'error');
    } finally {
      setBusy(null);
    }
  };

  if (IS_LOCAL_MODE) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <p className="creator-eyebrow">Приватный доступ · ссылки</p>
            <h1>Ссылки</h1>
            <p>Приватные ссылки для гостей без аккаунта</p>
          </div>
        </header>
        <EmptyState icon="share" title="В локальном режиме ссылок нет">
          Здесь библиотека хранится только в вашем браузере, и отдать файл гостю некому. Запустите сервер (
          <code>npm start</code>) — и созданная ссылка откроется у любого получателя с контролем срока и отзывом.
        </EmptyState>
      </section>
    );
  }

  const all = shares ?? [];
  const summary = useMemo(() => summarizeShares(all), [all]);

  const resolveTitle = useCallback(
    (share: Share) => {
      if (share.targetKind === 'track') {
        const track = tracksById.get(share.targetId);
        return track ? `${track.title} ${track.artist}` : '';
      }
      const playlist = playlists.find((item) => item.id === share.targetId);
      return playlist ? playlist.name : '';
    },
    [tracksById, playlists]
  );

  const visible = useMemo(
    () => filterShares(all, filter, query, resolveTitle),
    [all, filter, query, resolveTitle]
  );

  const canCreate = tracks.length > 0 || playlists.length > 0;

  return (
    <section className="page">
      <header className="creator-hero">
        <div className="creator-hero__main">
          <p className="creator-eyebrow">Приватный доступ · без пароля, с мгновенным отзывом</p>
          <h1>Ссылки</h1>
          <p className="creator-hero__lead">
            Делитесь отдельным треком или плейлистом: настраивайте срок жизни и лимит открытий, собирайте комментарии к
            секундам и отзывайте доступ в один клик.
          </p>
        </div>
        <div className="creator-hero__tools">
          <button
            type="button"
            className="btn btn--primary"
            disabled={!canCreate}
            aria-expanded={createOpen}
            onClick={() => setCreateOpen((value) => !value)}
          >
            <Icon name={createOpen ? 'close' : 'plus'} size={16} />
            {createOpen ? 'Закрыть форму' : 'Новая ссылка'}
          </button>
        </div>
      </header>

      <div className="creator-kpis">
        <div className="creator-kpi creator-kpi--accent">
          <span className="creator-kpi__icon">
            <Icon name="share" size={18} />
          </span>
          <strong className="creator-kpi__value">{summary.active}</strong>
          <span className="creator-kpi__label">Активных ссылок</span>
          <small className="creator-kpi__hint">
            всего {summary.total}{summary.inactive > 0 ? ` · в архиве ${summary.inactive}` : ''}
          </small>
        </div>
        <div className="creator-kpi creator-kpi--mint">
          <span className="creator-kpi__icon">
            <Icon name="play" size={18} />
          </span>
          <strong className="creator-kpi__value">{summary.streams}</strong>
          <span className="creator-kpi__label">Прослушиваний</span>
          <small className="creator-kpi__hint">открытий страницы: {summary.opens}</small>
        </div>
        <div className="creator-kpi creator-kpi--violet">
          <span className="creator-kpi__icon">
            <Icon name="download" size={18} />
          </span>
          <strong className="creator-kpi__value">{summary.downloads}</strong>
          <span className="creator-kpi__label">Скачиваний</span>
          <small className="creator-kpi__hint">гостей (хеши): {summary.visitors}</small>
        </div>
        <div className="creator-kpi creator-kpi--default">
          <span className="creator-kpi__icon">
            <Icon name="sparkle" size={18} />
          </span>
          <strong className="creator-kpi__value">{summary.comments}</strong>
          <span className="creator-kpi__label">Комментариев</span>
          <small className="creator-kpi__hint">отметки гостей к секундам</small>
        </div>
      </div>

      {createOpen && (
        <form className="panel shares-builder" onSubmit={create}>
          <div className="creator-panel-head">
            <div>
              <h2>Создать приватную ссылку</h2>
              <p className="muted">
                Адрес показывается один раз сразу после выпуска — сервер хранит только sha256-хеш токена.
              </p>
            </div>
          </div>

          <div className="shares-builder__grid">
            <label className="field">
              <span>Что отправляем</span>
              <select
                value={targetKind}
                onChange={(event) => setTargetKind(event.target.value as 'track' | 'playlist')}
              >
                <option value="track" disabled={tracks.length === 0}>
                  Трек ({tracks.length})
                </option>
                <option value="playlist" disabled={playlists.length === 0}>
                  Плейлист ({playlists.length})
                </option>
              </select>
            </label>

            <label className="field shares-builder__wide">
              <span>{targetKind === 'track' ? 'Трек' : 'Плейлист'}</span>
              <select value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
                {targetKind === 'track'
                  ? tracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.title} — {track.artist}
                      </option>
                    ))
                  : playlists.map((playlist) => (
                      <option key={playlist.id} value={playlist.id}>
                        {playlist.name} ({playlist.trackCount})
                      </option>
                    ))}
              </select>
            </label>

            <label className="field">
              <span>Подпись для себя</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="например, демо для лейбла"
                maxLength={120}
              />
            </label>

            <label className="field">
              <span>Срок жизни</span>
              <select value={ttl} onChange={(event) => setTtl(event.target.value)}>
                {TTL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Лимит открытий</span>
              <input
                value={maxPlays}
                onChange={(event) => setMaxPlays(event.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="без лимита"
                inputMode="numeric"
              />
            </label>
          </div>

          <div className="shares-builder__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setCreateOpen(false)} disabled={busy === 'create'}>
              Отмена
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!targetId || busy === 'create'}
              aria-busy={busy === 'create'}
            >
              <Icon name="share" size={16} />
              {busy === 'create' ? 'Выпускаем…' : 'Выпустить и скопировать'}
            </button>
          </div>
        </form>
      )}

      {fresh && (
        <section className="share__fresh shares-fresh-card" role="status" aria-label="Выпущенная ссылка">
          <div className="creator-panel-head">
            <div>
              <strong>Ссылка готова — сохраните адрес сейчас</strong>
              <p>Повторно показать этот токен сервер не сможет; при утере ссылку перевыпускают.</p>
            </div>
            <button type="button" className="iconbtn" aria-label="Скрыть карточку ссылки" onClick={() => setFresh(null)}>
              <Icon name="close" size={16} />
            </button>
          </div>
          <div className="share__url">
            <input readOnly value={fresh.url} aria-label="Адрес ссылки" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn--small btn--primary" onClick={() => void copy(fresh.url)}>
              Копировать
            </button>
          </div>
          <div className="share__freshActions">
            <a className="btn btn--small btn--ghost" href={fresh.url} target="_blank" rel="noreferrer">
              Открыть как гость
            </a>
            <button
              type="button"
              className="btn btn--small btn--ghost"
              onClick={() => {
                const labelText = fresh.title || 'Vision Audio';
                const text = `${labelText}\n${fresh.url}`;
                const native = canNativeShare({
                  hasNavigatorShare: typeof navigator !== 'undefined' && Boolean(navigator.share),
                  userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
                });
                if (native) {
                  void navigator.share({ title: labelText, text, url: fresh.url }).catch(() => void copy(text));
                } else {
                  void copy(text);
                }
              }}
            >
              Отправить
            </button>
            <button
              type="button"
              className="btn btn--small btn--ghost"
              aria-expanded={showEmbed}
              onClick={() => setShowEmbed((v) => !v)}
            >
              Код встраивания
            </button>
          </div>

          {showEmbed && (
            <div className="share__embed" role="group" aria-label="Код виджета">
              {(() => {
                const code = embedCode(fresh.url, fresh.targetKind);
                const oembed = oembedUrl(fresh.url);
                if (!code) return <p className="muted">Не удалось собрать код встраивания.</p>;
                return (
                  <>
                    <textarea
                      className="share__code"
                      readOnly
                      rows={3}
                      value={code}
                      aria-label="HTML iframe"
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <div className="share__freshActions">
                      <button type="button" className="btn btn--small" onClick={() => void copy(code, 'Код iframe скопирован')}>
                        Копировать iframe
                      </button>
                      {oembed && (
                        <button
                          type="button"
                          className="btn btn--small btn--ghost"
                          onClick={() => void copy(oembed, 'Адрес oEmbed скопирован')}
                        >
                          Копировать oEmbed
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </section>
      )}

      {failed && (
        <EmptyState
          icon="alert"
          title="Не удалось загрузить список ссылок"
          action={
            <button type="button" className="btn btn--primary" onClick={() => void load()}>
              Повторить
            </button>
          }
        >
          {failed}
        </EmptyState>
      )}

      {!failed && shares === null && (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      )}

      {!failed && shares !== null && all.length === 0 && (
        <EmptyState
          icon="share"
          title="Пока ни одной ссылки"
          action={
            canCreate ? (
              <button type="button" className="btn btn--primary" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={16} />
                Создать первую ссылку
              </button>
            ) : (
              <a className="btn btn--primary" href="#/library">
                Перейти в библиотеку
              </a>
            )
          }
        >
          {canCreate
            ? 'Создайте ссылку здесь, в меню трека «⋯» или на странице плейлиста. Гость услышит музыку в браузере без пароля.'
            : 'Сначала загрузите трек в библиотеку — после этого на него можно выпустить приватную ссылку.'}
        </EmptyState>
      )}

      {!failed && shares !== null && all.length > 0 && (
        <>
          <div className="shares-toolbar">
            <div className="chips" role="group" aria-label="Фильтр ссылок">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  className={`chip${filter === item.id ? ' is-active' : ''}`}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {all.length > 4 && (
              <FilterField
                value={query}
                onChange={setQuery}
                label="Поиск по ссылкам"
                placeholder="Подпись, трек или плейлист"
              />
            )}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon="share"
              title="В этом фильтре ссылок нет"
              action={
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setFilter('all');
                    setQuery('');
                  }}
                >
                  Показать все ({all.length})
                </button>
              }
            >
              Попробуйте переключить фильтр или очистить строку поиска.
            </EmptyState>
          ) : (
            <div className="shares">
              {visible.map((share) => {
                const track = share.targetKind === 'track' ? tracksById.get(share.targetId) ?? null : null;
                const playlist =
                  share.targetKind === 'playlist'
                    ? playlists.find((item) => item.id === share.targetId) ?? null
                    : null;
                const dead = isDeadShare(share);
                const stateText = shareStateLabel(share);
                const hits = share.stats?.hits ?? {};
                const canOpenDetails = Boolean(track || playlist);

                return (
                  <article key={share.id} className={`shares__row${dead ? ' is-dead' : ''}`}>
                    {track ? (
                      <Cover track={track} size={48} />
                    ) : (
                      <span className="brand__mark" aria-hidden="true">
                        <Icon name="disc" size={18} />
                      </span>
                    )}

                    <div className="shares__meta">
                      <div className="shares__titleRow">
                        <strong>{share.title || track?.title || playlist?.name || 'Ссылка'}</strong>
                        <span className={`creator-badge${dead ? ' creator-badge--muted' : ' creator-badge--ok'}`}>
                          {stateText}
                        </span>
                      </div>
                      <span>
                        {share.targetKind === 'track' ? 'Трек' : 'Плейлист'}
                        {track
                          ? ` · ${track.title} — ${track.artist}`
                          : playlist
                            ? ` · ${playlist.name} (${playlist.trackCount} ${plural(playlist.trackCount, 'трек', 'трека', 'треков')})`
                            : ' · объект удалён из библиотеки'}
                        {' · '}
                        {formatRelativeTime(share.lastSeenAt)}
                      </span>
                      <span className="muted shares__numbers">
                        открытий {share.plays}
                        {share.maxPlays ? ` из ${share.maxPlays}` : ''} · поток {hits.stream ?? 0} · скачиваний{' '}
                        {hits.download ?? 0} · гостей {share.stats?.visitors ?? 0}
                        {share.comments ? ` · комментариев ${share.comments}` : ''}
                      </span>
                    </div>

                    <div className="shares__actions">
                      {canOpenDetails && (
                        <button
                          type="button"
                          className="btn btn--small btn--ghost"
                          onClick={() => {
                            if (track) setModalTarget({ kind: 'track', track });
                            else if (playlist) setModalTarget({ kind: 'playlist', id: playlist.id, name: playlist.name });
                          }}
                        >
                          Комментарии{share.comments ? ` (${share.comments})` : ''}
                        </button>
                      )}
                      {!dead ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--small btn--ghost"
                            disabled={busy === share.id}
                            aria-busy={busy === share.id}
                            onClick={() => void rotate(share)}
                            title="Выпустить новый адрес; прежний сразу перестанет работать"
                          >
                            Перевыпустить
                          </button>
                          <button
                            type="button"
                            className="btn btn--small btn--ghost"
                            disabled={busy === share.id}
                            onClick={() => void revoke(share)}
                          >
                            Отозвать
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--small btn--ghost"
                          disabled={busy === share.id}
                          onClick={() => void purge(share)}
                        >
                          Удалить запись
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <Note title="Безопасность ссылок">
        Сервер не хранит открытые токены ссылок — в базе данных лежит только их sha256-хеш. Если адрес ушёл не туда,
        нажмите «Перевыпустить» или «Отозвать»: старый адрес перестанет открываться мгновенно.
      </Note>

      {modalTarget && (
        <ShareModal
          target={modalTarget}
          onClose={() => {
            setModalTarget(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
