import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dashboard } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { ArtistHrefLink } from './shared';
import { formatRelativeTime, summarizeDashboard } from './metrics';
import { EmptyState, Note } from '../listener/shared';
import { plural } from '../listener/music';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon } from '../ui';

/**
 * Дашборд автора / владельца библиотеки (этап E, ТЗ §6.10).
 *
 * Показывает только реальные цифры из `api.dashboard(days)`: прослушивания,
 * дослушивания до конца, свои прослушивания против гостевых по приватным
 * ссылкам, популярные треки и обезличенные sha256-отпечатки мест. Уникальных
 * слушателей по аккаунтам, подписчиков, сохранений треков другими людьми,
 * географии и источников трафика в продукте нет — они не имитируются.
 */
export function DashboardPage({ onUpload }: { onUpload?: () => void }) {
  const { tracks } = useLibrary();
  const player = usePlayer();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tracksById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);

  const load = useCallback(() => {
    if (IS_LOCAL_MODE) return () => {};
    let cancelled = false;
    setData(null);
    setError(null);
    api
      .dashboard(days)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Не удалось получить статистику');
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  useEffect(() => load(), [load]);

  if (IS_LOCAL_MODE) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <p className="creator-eyebrow">Аналитика · дашборд</p>
            <h1>Дашборд прослушиваний</h1>
            <p>Динамика по дням, дослушивания и популярные треки</p>
          </div>
          <a className="btn btn--ghost" href="#/stats">
            <Icon name="stats" size={16} />
            Статистика библиотеки
          </a>
        </header>
        <EmptyState
          icon="chart"
          title="В локальном режиме журнал прослушиваний не ведётся"
          action={
            <a className="btn btn--primary" href="#/stats">
              Открыть статистику медиатеки
            </a>
          }
        >
          В браузерной версии (GitHub Pages) нет сервера, который считает прослушивания по дням и гостевым ссылкам.
          Сводка по вашим трекам, жанрам и размеру коллекции доступна в разделе «Статистика».
        </EmptyState>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page">
        <header className="page__head">
          <div>
            <p className="creator-eyebrow">Аналитика · дашборд</p>
            <h1>Дашборд прослушиваний</h1>
          </div>
        </header>
        <EmptyState
          icon="alert"
          title="Дашборд не открылся"
          action={
            <button type="button" className="btn btn--primary" onClick={load}>
              Повторить запрос
            </button>
          }
        >
          {error}
        </EmptyState>
      </section>
    );
  }

  const summary = data ? summarizeDashboard(data) : null;
  const maxPlays = Math.max(1, ...(data?.byDay ?? []).map((day) => day.plays));

  const cards = [
    {
      label: 'Прослушиваний',
      value: summary ? String(summary.plays) : '—',
      hint: summary?.peakDay ? `пик ${summary.peakDay.plays} (${summary.peakDay.day.slice(5)})` : 'за период',
      icon: 'play',
      tone: 'accent',
    },
    {
      label: 'Дослушано до конца',
      value: summary ? String(summary.completed) : '—',
      hint: summary && summary.plays > 0 ? `${summary.completionRate}% от всех запусков` : 'полные прослушивания',
      icon: 'check',
      tone: 'mint',
    },
    {
      label: 'По ссылкам',
      value: summary ? String(summary.sharedPlays) : '—',
      hint: summary ? `свои: ${summary.ownerPlays}` : 'гостевые открытия',
      icon: 'share',
      tone: 'violet',
    },
    {
      label: 'Треков звучало',
      value: summary ? String(summary.tracksPlayed) : '—',
      hint: summary ? `мест (хеши): ${summary.listenerFingerprints}` : 'разных релизов',
      icon: 'music',
      tone: 'default',
    },
  ] as const;

  return (
    <section className="page">
      <header className="creator-hero">
        <div className="creator-hero__main">
          <p className="creator-eyebrow">Аналитика автора · события сервера</p>
          <h1>Дашборд</h1>
          <p className="creator-hero__lead">
            {data
              ? `Прослушивания за ${data.days} ${plural(data.days, 'день', 'дня', 'дней')} · свои запуски и прослушивания по приватным ссылкам`
              : 'Загружаем журнал прослушиваний…'}
          </p>
        </div>
        <div className="creator-hero__tools">
          <div className="creator-segmented" role="group" aria-label="Период статистики">
            {[7, 30, 90].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                className={`btn btn--sm${days === value ? ' btn--primary' : ' btn--ghost'}`}
                onClick={() => setDays(value)}
              >
                {value} дн
              </button>
            ))}
          </div>
          <a className="btn btn--ghost btn--sm" href="#/stats">
            <Icon name="stats" size={15} />
            Библиотека
          </a>
          {onUpload && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onUpload}>
              <Icon name="upload" size={15} />
              Загрузить
            </button>
          )}
        </div>
      </header>

      <div className="creator-kpis">
        {cards.map((card) => (
          <div key={card.label} className={`creator-kpi creator-kpi--${card.tone}`}>
            <span className="creator-kpi__icon">
              <Icon name={card.icon} size={18} />
            </span>
            <strong className="creator-kpi__value">{card.value}</strong>
            <span className="creator-kpi__label">{card.label}</span>
            <small className="creator-kpi__hint">{card.hint}</small>
          </div>
        ))}
      </div>

      {!data && (
        <div className="skeleton-list">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      )}

      {data && !data.totals.plays && (
        <EmptyState
          icon="play"
          title="За выбранный период прослушиваний нет"
          action={
            <a className="btn btn--primary" href="#/library">
              Перейти в библиотеку
            </a>
          }
        >
          {data.hint ?? 'Включите любой трек или отправьте приватную ссылку — статистика появится сразу.'}
        </EmptyState>
      )}

      {data && data.totals.plays > 0 && (
        <div className="panel-grid">
          <section className="panel dashboard-panel--chart" aria-labelledby="dash-days-title">
            <div className="creator-panel-head">
              <div>
                <h2 id="dash-days-title">Динамика по дням</h2>
                <p className="muted">
                  Свои: {data.sources.owner} · по ссылкам: {data.sources.share}
                </p>
              </div>
              <div className="creator-legend" aria-hidden="true">
                <span><i className="creator-dot creator-dot--owner" /> свои</span>
                <span><i className="creator-dot creator-dot--shared" /> по ссылкам</span>
              </div>
            </div>
            <div className="dashboard-chart" role="img" aria-label={`Прослушивания за ${data.days} дней`}>
              {data.byDay.map((day) => {
                const height = day.plays > 0 ? Math.max(6, (day.plays / maxPlays) * 100) : 2;
                return (
                  <div
                    className="dashboard-chart__col"
                    key={day.day}
                    title={`${day.day}: ${day.plays} прослушиваний${day.shared ? ` (по ссылкам: ${day.shared})` : ''}`}
                  >
                    <i
                      className={day.shared && day.shared >= day.plays ? 'is-shared' : undefined}
                      style={{ height: `${height}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="dashboard-chart__axis">
              <span>{data.byDay[0]?.day.slice(5)}</span>
              <span>{data.byDay.at(-1)?.day.slice(5)}</span>
            </div>
            <p className="muted">
              Повтор одного трека в течение получаса считается один раз, чтобы цикл не накручивал шкалу.
            </p>
          </section>

          <section className="panel" aria-labelledby="dash-top-title">
            <div className="creator-panel-head">
              <div>
                <h2 id="dash-top-title">Популярные треки</h2>
                <p className="muted">По числу запусков за период</p>
              </div>
            </div>
            <ol className="creator-top-list">
              {data.topTracks.map((item) => {
                const full = tracksById.get(item.id) ?? null;
                return (
                  <li key={item.id} className="creator-top-row">
                    {full ? (
                      <button
                        type="button"
                        className="creator-top-play"
                        onClick={() => player.play(full, tracks)}
                        aria-label={`Слушать ${full.title}`}
                      >
                        <Cover track={full} size={40} />
                      </button>
                    ) : (
                      <span className="creator-top-missing" aria-hidden="true">
                        <Icon name="music" size={16} />
                      </span>
                    )}
                    <div className="creator-top-meta">
                      {item.deleted ? (
                        <em className="muted">трек удалён из библиотеки</em>
                      ) : (
                        <a className="creator-top-title" href={`#/track/${item.id}`}>
                          {item.title ?? 'Без названия'}
                        </a>
                      )}
                      {item.artist ? <ArtistHrefLink artist={item.artist} /> : null}
                    </div>
                    <div className="creator-top-stats">
                      <strong>{item.plays}</strong>
                      {item.completed > 0 && <small>{item.completed} до конца</small>}
                    </div>
                  </li>
                );
              })}
            </ol>
            {!data.topTracks.length && <p className="muted">Топ появится после первых прослушиваний.</p>}
          </section>

          <section className="panel dashboard-panel--wide" aria-labelledby="dash-places-title">
            <div className="creator-panel-head">
              <div>
                <h2 id="dash-places-title">Обезличенные места прослушиваний</h2>
                <p className="muted">Короткие отпечатки sha256 вместо IP-адресов и географии</p>
              </div>
              <a className="btn btn--ghost btn--sm" href="#/shares">
                Управлять ссылками
              </a>
            </div>
            {data.listeners.length ? (
              <ul className="dashboard-listeners">
                {data.listeners.map((listener) => (
                  <li key={listener.id}>
                    <code>{listener.id}</code>
                    <span>
                      {listener.plays} {plural(listener.plays, 'прослушивание', 'прослушивания', 'прослушиваний')} ·{' '}
                      {listener.tracks} {plural(listener.tracks, 'трек', 'трека', 'треков')}
                    </span>
                    <small className="muted">последний раз {formatRelativeTime(listener.lastSeen)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Данных об отпечатках пока нет.</p>
            )}
          </section>
        </div>
      )}

      <Note title="Честная аналитика">
        Уникальных слушателей по аккаунтам, подписчиков, сохранений другими пользователями, стран и источников трафика в
        этой версии нет: legacy-сервер работает для одного владельца и не собирает персональные данные гостей.
      </Note>
    </section>
  );
}
