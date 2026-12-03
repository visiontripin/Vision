# Целевая архитектура


> **Целевой дизайн, не текущий код.** Здесь описано то, к чему идём в фазах Ф1–Ф5; реализация может отличаться.
> Фактический контракт сегодня — `GET /api/v2/openapi.json` (`services/api/src/platform/openapi.js`), фактическая схема — `services/api/src/platform/migrations/`.
> Источник: `docs/ROADMAP-v2.md` (версия 2.0-draft от 2026-11-12), раздел §5. Расхождение с кодом — повод для ADR, а не для молчаливой правки.

## Принципы

1. **Один контракт — много клиентов.** Типы и SDK живут в `packages/shared`, генерируются из OpenAPI.
2. **Разделение путей:** тяжёлое (транскодинг, фингерпринт, эмбеддинги, синтез речи) — в воркерах и очередях, никогда в HTTP-запросе.
3. **Эфир собирается заранее.** Планировщик отдаёт клиенту расписание сегментов на 10–15 минут вперёд; клиент играет их секвенсором. Серверный live-mix — позже.
4. **Приватность по умолчанию сохраняется** для личного режима, но публичный контур — отдельная зона с явным согласием на публикацию.
5. **Всё измеряемо.** Любая фича выходит с событием и дашбордом, иначе она не принята.

## Компоненты

- `apps/web` — слушатель + кабинет артиста + модератор (React 19 + Vite)
- `apps/mobile` — Expo, заморожен до Ф5
- `apps/desktop` — Tauri, заморожен
- `apps/console` — админка заморожена, критичные функции переезжают в `web/admin`
- `packages/shared` — типы + SDK из OpenAPI
- `packages/ui` — (опционально) общие компоненты плеера
- `services/api` — HTTP: identity, catalog, shares, radio-api, ads-api, billing-api, admin
- `services/ingest` — воркер: transcode → fingerprint → moderation → embeddings → publish
- `services/radio` — планировщик эфира, сценарный движок, подбор вставок
- `services/recsys` — эмбеддинги, ANN, профиль вкуса, ранжирование
- `services/voice` — TTS-синтез, кэш реплик, микс/ducking-метаданные
- `services/events` — приём событий, дедуп, антифрод, запись в витрины
- `infra` — Postgres (+pgvector), Redis (очереди/лимиты/кэш), S3/MinIO, CDN, метрики

## Технологический стек (целевой)

| Слой | Сейчас | Цель | Комментарий |
|---|---|---|---|
| БД | `node:sqlite` | **Postgres 16 + pgvector** | миграции нумерованные, SQLite — только local-mode |
| Хранилище | локальный диск | **S3/MinIO + CDN** | lifecycle: оригинал → cold, варианты → hot |
| Очереди | очередь в процессе | **Redis + воркеры** (BullMQ или своё на Redis) | ретраи, dead-letter, идемпотентность |
| Поиск | FTS5 | **Postgres FTS** (+ позже Meilisearch) | сохранить поведение префиксного поиска |
| Векторы | — | **pgvector** | 512-мерные эмбеддинги, ivfflat/hnsw |
| Эфир | — | секвенсор на клиенте + планировщик на сервере | ADR-0014 |
| HLS | сервер есть, клиента нет | **hls.js (MSE)** | Ф3.13 |
| TTS | — | облачный движок + локальный фолбэк | кэш по `hash(text+voice+params)` |
| Фингерпринт | — | внешний API (AudD/ACRCloud) + свой кэш | Ф1.5 |
| Типы API | JS | **JSDoc + checkJS**, далее TS | Ф0.7 |

## Потоки данных

**Загрузка трека:**
client → `POST /api/v2/tracks` (multipart, quarantine) → ingest: magic bytes → sha256 → transcode (opus/aac) → loudnorm −14 LUFS → fingerprint → match? → moderation_queue / auto_reject → embeddings (CLAP/ONNX) → tags/mood → publish → catalog + CDN invalidation → событие `track.published`.

**Формирование волны:**
client → `POST /api/v2/radio/session` {mood, context} → recsys: candidates (ANN + tags + fresh + editorial + promo-slot) → ranking + diversity (MMR) → music blocks → radio: вставка host/quiz/lifehack/weather/news/jingle/ad по правилам частот → voice: TTS из кэша или синтез → S3 → ответ: schedule на 10–15 мин + mix-метаданные → client: секвенсор, crossfade, ducking, события play/skip/finish.
