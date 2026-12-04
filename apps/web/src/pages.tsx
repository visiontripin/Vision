import { useEffect, useRef, useState } from 'react';
import {
  type ExternalTrack,
  type CrashItem,
  type CrashSummary,
  type PersonalFeed,
} from '@vision/shared';
import { api, IS_LOCAL_MODE } from './api';
import { TrackList } from './components/TrackList';
import { formatRelativeTime } from './creator/metrics';
import { usePlayer } from './state/player';
import { Icon, useToast } from './ui';

/**
 * «Для вас» (J3): подборки из собственной истории — без внешних сервисов и без
 * «рекомендаций», которые нечем объяснить. У каждой секции есть причина, и это
 * главное отличие от бесконечной ленты: человек видит, **почему** эти треки.
 *
 * В локальном режиме (IndexedDB на GitHub Pages) подборок нет: серверная история
 * прослушиваний там не ведётся, а притворяться, что мы что-то знаем, нельзя.
 */
export function PersonalPage() {
  const player = usePlayer();
  const [feed, setFeed] = useState<PersonalFeed | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (IS_LOCAL_MODE) return;
    let cancelled = false;
    api
      .personal()
      .then((result) => {
        if (!cancelled) setFeed(result);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Не удалось собрать подборки');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (IS_LOCAL_MODE) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <h1>Для вас</h1>
            <p>Подборки по истории прослушиваний</p>
          </div>
        </header>
        <div className="empty">
          <h3>Здесь нужен сервер</h3>
          <p>
            Подборки строятся по истории прослушиваний на сервере. В локальном режиме
            (GitHub Pages) история не ведётся — откройте свою копию Vision Server.
          </p>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page">
        <div className="empty">
          <h3>Подборки не собрались</h3>
          <p>{error}</p>
        </div>
      </section>
    );
  }

  if (!feed) {
    return (
      <section className="page">
        <div className="skeleton-list">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1>{feed.greeting}</h1>
          <p>
            {feed.sections.length
              ? `${feed.libraryTracks} треков в библиотеке · подборки обновляются раз в день`
              : 'Пока нечего показать'}
          </p>
        </div>
        <a className="btn btn--ghost btn--small" href="#/library">
          <Icon name="music" size={15} />
          Вся библиотека
        </a>
      </header>

      {!feed.sections.length && (
        <div className="empty">
          <h3>Подборок пока нет</h3>
          <p>{feed.hint ?? 'Послушайте несколько треков — и они появятся.'}</p>
        </div>
      )}

      {feed.sections.map((section) => (
        <div className="personal-section" key={section.key}>
          <div className="personal-section__head">
            <div>
              <h2>{section.title}</h2>
              <p>{section.reason}</p>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => player.playQueue(section.tracks, 0)}
            >
              <Icon name="play" size={14} />
              Слушать всё
            </button>
          </div>
          <TrackList
            tracks={section.tracks}
            onPlay={(track) => player.play(track, section.tracks)}
            emptyTitle="Пусто"
            emptyHint="Подборка пересчитается после следующих прослушиваний."
          />
        </div>
      ))}
    </section>
  );
}

export { isDeadShare } from './creator/metrics';

/* ---------------------- внешние ссылки (SoundCloud) ---------------------- */

/**
 * «Чужие» треки: у нас только метаданные, звук отдаёт официальный плеер
 * источника со своих серверов. Никакого скачивания и проксирования.
 */
export function ExternalPage() {
  const { push } = useToast();
  const [items, setItems] = useState<ExternalTrack[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ url: string; code: string; message: string }[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(!IS_LOCAL_MODE);
  const listInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (IS_LOCAL_MODE) return;
    let alive = true;
    api
      .external()
      .then((list) => {
        if (alive) setItems(list);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const urls = input
      .split(/[\n,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (!urls.length) return;

    setBusy(true);
    setFailed([]);
    try {
      const result = await api.importExternal(urls);
      setItems((prev) => {
        const known = new Set(prev.map((item) => item.id));
        return [...result.added.filter((item) => !known.has(item.id)), ...prev];
      });
      setFailed(result.failed);
      setInput('');
      const updated = result.added.filter((item) => !item.created).length;
      if (result.added.length) {
        push(
          updated
            ? `Добавлено ${result.added.length - updated}, обновлено ${updated}`
            : `Добавлено ссылок: ${result.added.length}`
        );
      }
      if (!result.added.length && result.failed.length) push(result.failed[0].message, 'error');
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось добавить ссылки', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** Массовый импорт из .txt/.csv: достаём ссылки, шлём пачками по 50. */
  const importList = async (file: File) => {
    setBusy(true);
    setFailed([]);
    try {
      const text = await file.text();
      const urls = Array.from(text.matchAll(/https?:\/\/[^\s,"']+/g)).map((match) => match[0]);
      if (!urls.length) {
        push('В файле не нашлось ссылок', 'error');
        return;
      }

      let addedCount = 0;
      const collected: ExternalTrack[] = [];
      const problems: { url: string; code: string; message: string }[] = [];

      for (let i = 0; i < urls.length; i += 50) {
        try {
          const result = await api.importExternal(urls.slice(i, i + 50));
          collected.push(...result.added);
          addedCount += result.added.length;
          problems.push(...result.failed);
        } catch (error) {
          problems.push({
            url: `${i + 1}–${Math.min(urls.length, i + 50)}`,
            code: 'batch_failed',
            message: error instanceof Error ? error.message : 'Пачка не загрузилась',
          });
        }
      }

      setItems((prev) => {
        const known = new Set(prev.map((item) => item.id));
        return [...collected.filter((item) => !known.has(item.id)), ...prev];
      });
      setFailed(problems);
      push(`Из файла добавлено: ${addedCount} из ${urls.length}`);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось прочитать файл', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: ExternalTrack) => {
    try {
      await api.deleteExternal(item.id);
      setItems((prev) => prev.filter((entry) => entry.id !== item.id));
      if (openId === item.id) setOpenId(null);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось удалить ссылку', 'error');
    }
  };

  if (IS_LOCAL_MODE) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <h1>Из SoundCloud</h1>
            <p>Раздел работает в режиме с сервером — в статической версии внешние ссылки не хранятся.</p>
          </div>
        </header>
        <div className="empty">
          <div className="empty__icon">
            <Icon name="external" size={34} />
          </div>
          <h3>Нужен сервер Vision Audio</h3>
          <p>
            Запустите <code>npm start</code> и откройте приложение по адресу API — тогда ссылки
            на треки SoundCloud можно будет собирать в отдельную полку.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1>Из SoundCloud</h1>
          <p>{items.length} внешних ссылок · звук играет официальный плеер источника</p>
        </div>
      </header>

      <form className="import" onSubmit={submit}>
        <label className="import__label" htmlFor="import-urls">
          Ссылки на треки или плейлисты — по одной в строке
        </label>
        <textarea
          id="import-urls"
          className="import__area"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={'https://soundcloud.com/artist/track\nhttps://soundcloud.com/artist/sets/playlist'}
          rows={3}
          spellCheck={false}
        />
        <div className="import__actions">
          <button type="submit" className="btn btn--primary" disabled={busy || !input.trim()}>
            <Icon name="plus" size={16} />
            {busy ? 'Проверяем ссылки…' : 'Добавить'}
          </button>
          <button
            type="button"
            className="btn btn--small"
            disabled={busy}
            onClick={() => listInput.current?.click()}
          >
            Список из .txt/.csv
          </button>
          <input
            ref={listInput}
            type="file"
            accept=".txt,.csv,text/plain,text/csv"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importList(file);
              event.target.value = '';
            }}
          />
          <span className="import__hint">
            Сохраняются только название, автор и код официального плеера. Аудио не скачивается.
          </span>
        </div>
      </form>

      {failed.length > 0 && (
        <ul className="import__errors" role="alert">
          {failed.map((item) => (
            <li key={item.url}>
              <code>{item.url}</code> — {item.message}
            </li>
          ))}
        </ul>
      )}

      {loading ? (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="empty">
          <div className="empty__icon">
            <Icon name="external" size={34} />
          </div>
          <h3>Пока ни одной ссылки</h3>
          <p>
            Вставьте ссылку на публичный трек — появится карточка с кнопкой «Слушать». Трек
            останется на серверах SoundCloud, а у нас будет только закладка.
          </p>
        </div>
      ) : (
        <div className="external-grid">
          {items.map((item) => {
            const hue = (item.title.charCodeAt(0) * 37 + item.title.length * 13) % 360;
            const open = openId === item.id;
            return (
              <article key={item.id} className={`external${open ? ' is-open' : ''}`}>
                <div
                  className="external__cover"
                  style={{ background: `linear-gradient(135deg, hsl(${hue} 62% 30%), hsl(${(hue + 50) % 360} 60% 16%))` }}
                  aria-hidden="true"
                >
                  {item.title.slice(0, 1).toUpperCase()}
                </div>

                <div className="external__body">
                  <strong className="external__title" title={item.title}>
                    {item.title}
                  </strong>
                  <span className="external__artist">{item.artist ?? 'Неизвестный автор'}</span>
                  <span className="external__badge">SoundCloud · не хранится у нас</span>
                </div>

                <div className="external__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : item.id)}
                  >
                    <Icon name={open ? 'pause' : 'play'} size={14} />
                    {open ? 'Свернуть' : 'Слушать'}
                  </button>
                  <a
                    className="btn btn--ghost btn--sm"
                    href={item.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть
                    <Icon name="external" size={13} />
                  </a>
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={`Удалить ссылку ${item.title}`}
                    onClick={() => void remove(item)}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>

                {open && (
                  <div className="external__player">
                    <iframe
                      title={`Плеер SoundCloud: ${item.title}`}
                      width="100%"
                      height={166}
                      loading="lazy"
                      allow="autoplay; encrypted-media"
                      src={item.embedUrl}
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Падения (Фаза 3, H5).
 *
 * Задача экрана — не «показать красивые графики», а ответить на два вопроса:
 * что именно падает и на какой версии. Поэтому сверху — сводка по группам и
 * установкам, ниже — лента с раскрывающимся стеком. Одинаковые падения приходят
 * уже схлопнутыми, счётчик `×N` показывает, сколько раз повторилось.
 */
export function CrashesPage() {
  const [items, setItems] = useState<CrashItem[] | null>(null);
  const [summary, setSummary] = useState<CrashSummary | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { push } = useToast();

  const load = () => {
    let alive = true;
    setBusy(true);
    Promise.all([api.listCrashes({ limit: 50 }), api.crashSummary(7)])
      .then(([page, sum]) => {
        if (!alive) return;
        setItems(page.items);
        setSummary(sum);
        setError(null);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : 'Не удалось прочитать отчёты');
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  };

  useEffect(() => {
    if (IS_LOCAL_MODE) return;
    return load();
  }, []);

  if (IS_LOCAL_MODE) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <h1>Падения</h1>
            <p>Журнал клиентских сбоев на сервере</p>
          </div>
        </header>
        <div className="empty">
          <div className="empty__icon">
            <Icon name="alert" size={34} />
          </div>
          <h3>Раздел работает с сервером</h3>
          <p>
            Отчёты о падениях собираются на вашем экземпляре Vision Server. В статической сборке
            в браузере ошибок других устройств нет.
          </p>
        </div>
      </section>
    );
  }

  const prune = async () => {
    setBusy(true);
    try {
      const result = await api.pruneCrashes();
      push(`Удалено отчётов: ${result.removed}`);
      load();
    } catch (e) {
      push(e instanceof Error ? e.message : 'Чистка не удалась', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <h1>Падения</h1>
            <p>Сводка клиентских ошибок по приложениям и версиям</p>
          </div>
        </header>
        <div className="empty">
          <div className="empty__icon">
            <Icon name="alert" size={34} />
          </div>
          <h3>Отчёты о падениях недоступны</h3>
          <p>{error}</p>
          <button type="button" className="btn btn--small" onClick={load}>
            Повторить
          </button>
        </div>
      </section>
    );
  }

  if (!items || !summary) {
    return (
      <section className="page">
        <div className="skeleton-list">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="stack">
      <div className="row row--between">
        <h2 className="page-title">Падения</h2>
        <div className="row">
          <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={load}>
            Обновить
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            disabled={busy || items.length === 0}
            onClick={() => void prune()}
            title="Удаляет отчёты старше 90 дней"
          >
            Чистка
          </button>
        </div>
      </div>

      <div className="cards">
        <div className="card">
          <span className="muted">Событий за 7 дней</span>
          <strong className="card__value">{summary.events}</strong>
        </div>
        <div className="card">
          <span className="muted">Разных падений</span>
          <strong className="card__value">{summary.groups}</strong>
        </div>
        <div className="card">
          <span className="muted">Установок</span>
          <strong className="card__value">{summary.devices}</strong>
        </div>
      </div>

      {summary.hint && <p className="hint">{summary.hint}</p>}

      {summary.events > 0 && (
        <p className="hint">
          По приложениям: {summary.byApp.map((row) => `${row.app} — ${row.events}`).join(', ')}. По версиям:{' '}
          {summary.byVersion.map((row) => `${row.version ?? 'без версии'} (${row.events})`).join(', ')}.
        </p>
      )}

      {items.length === 0 ? (
        <p className="muted">
          Отчётов нет — это хорошая новость. Если приложение всё же падало, проверьте, что сборка
          содержит репортер: мобильное и веб-приложения отправляют отчёты по умолчанию.
        </p>
      ) : (
        <div className="stack stack--tight">
          {items.map((item) => (
            <article key={item.id} className="card">
              <div className="row row--between">
                <strong>
                  {item.name ?? 'Ошибка'}: {item.message ?? 'без описания'}
                </strong>
                <span className="badge">{item.count}×</span>
              </div>
              <span className="muted">
                {item.app} {item.version ?? ''} · {item.platform ?? '—'} · первый раз {formatRelativeTime(item.firstAt)},{' '}
                последний {formatRelativeTime(item.lastAt)}
              </span>
              <div className="row">
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => setOpen(open === item.id ? null : item.id)}
                >
                  {open === item.id ? 'Скрыть стек' : 'Показать стек'}
                </button>
              </div>
              {open === item.id && (
                <pre className="crash-stack">
                  {item.stack ?? 'стека нет'}
                  {item.context ? `\n\nконтекст: ${JSON.stringify(item.context, null, 2)}` : ''}
                  {item.deviceId ? `\nустановка: ${item.deviceId}` : ''}
                </pre>
              )}
            </article>
          ))}
        </div>
      )}

      <p className="hint">
        Приём открыт без токена осознанно: приложение падает и до входа, и после истечения сессии.
        Защита — размер отчёта (16 КБ) и лимит по установке (60 разных падений в час). Адресов нет,
        идентификатор установки совпадает с тем, что у трекера реплик.
      </p>
    </section>
  );
}
