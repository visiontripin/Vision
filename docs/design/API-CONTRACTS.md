# Контракты API


> **Целевой дизайн, не текущий код.** Здесь описано то, к чему идём в фазах Ф1–Ф5; реализация может отличаться.
> Фактический контракт сегодня — `GET /api/v2/openapi.json` (`services/api/src/platform/openapi.js`), фактическая схема — `services/api/src/platform/migrations/`.
> Источник: `docs/ROADMAP-v2.md` (версия 2.0-draft от 2026-11-12), раздел §7. Расхождение с кодом — повод для ADR, а не для молчаливой правки.

Версия `/api/v2`. Старый `/api/*` остаётся алиасом для существующих клиентов до Ф5. Полная схема — `openapi.v2.json`, генерируется из кода и проверяется контрактными тестами.

## Идентичность

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v2/auth/register` | регистрация (email + пароль / OAuth) |
| POST | `/api/v2/auth/login` | access (15 мин) + refresh (30 дней, ротация) |
| POST | `/api/v2/auth/refresh` | обновление пары |
| POST | `/api/v2/auth/2fa/enable` | TOTP для артистов и админов |
| GET | `/api/v2/me` | профиль, роль, квоты |
| PATCH | `/api/v2/me` | профиль, локаль, гео |
| POST | `/api/v2/me/artist` | включить профиль артиста + подтверждение прав |

## Каталог и загрузки

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v2/tracks` | загрузка → `202 {id, status:"quarantine"}` |
| GET | `/api/v2/tracks/:id` | карточка + статус модерации |
| PATCH | `/api/v2/tracks/:id` | метаданные (только владелец) |
| POST | `/api/v2/tracks/:id/publish` | запрос публикации (после модерации) |
| GET | `/api/v2/catalog` | публичный каталог: `q, genre, mood, sort, limit, offset` |
| GET | `/api/v2/artists/:id` | витрина артиста |
| POST | `/api/v2/artists/:id/follow` | подписка |
| GET | `/api/v2/tracks/:id/similar` | похожие треки |

## Волна и эфир

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v2/radio/session` | старт: `{mood, context}` → `session_id` + первый блок расписания |
| GET | `/api/v2/radio/:session/next?ahead=900` | дозагрузка расписания (10–15 мин) |
| POST | `/api/v2/radio/:session/skip` | скип + пересборка хвоста |
| POST | `/api/v2/radio/:session/feedback` | `{segment_id, reaction}` — настройка частот вставок |
| POST | `/api/v2/radio/:session/quiz/:id/answer` | ответ на викторину |
| GET / PATCH | `/api/v2/radio/prefs` | частота ведущего, викторины, погода, новости, реклама |

## События

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v2/events` | батч событий `{kind, track_id, position, session_id, ts}` |
| GET | `/api/v2/me/history` | история |
| GET | `/api/v2/me/taste` | объяснимый профиль вкуса |

## Модерация и права

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/v2/moderation/queue` | очередь (роль `moderator`) |
| POST | `/api/v2/moderation/:id/decision` | approve / reject / escalate + причина |
| POST | `/api/v2/claims` | жалоба правообладателя (публичная форма) |
| POST | `/api/v2/claims/:id/counter` | встречное уведомление |
| GET | `/api/v2/admin/claims` | реестр с SLA |

## Монетизация

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v2/promo/campaigns` | создать кампанию продвижения |
| GET | `/api/v2/promo/campaigns/:id/report` | показы, дослушивания, расход |
| POST | `/api/v2/ads/campaigns` | рекламная кампания (обязательные `erid`, `ord_contract_id`) |
| GET | `/api/v2/ads/slot?session=…` | следующий слот с учётом cap и таргетинга |
| POST | `/api/v2/billing/topup` | пополнение, чек |
| GET | `/api/v2/label/candidates` | A&R-скоринг |
| GET | `/api/v2/label/royalties/:period` | начисления |

**Общие правила контракта:** ошибки — `{error:{code,message,request_id}}`; пагинация — `X-Total-Count`; медиа — только подписанные короткоживущие URL; идемпотентность — заголовок `Idempotency-Key` на всех платежных и загрузочных ручках.
