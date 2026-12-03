# Участие в разработке Vision Audio

Практическая инструкция: как вносить изменения, чтобы репозиторий оставался рабочим, а CI — зелёным.
Роли — [`docs/ROLES.md`](docs/ROLES.md), каталог документов — [`docs/INDEX.md`](docs/INDEX.md), план — [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Ветки

- `main` — стабильная ветка. Изменения приходят только через PR с зелёным CI.
- Одна рабочая ветка (in work). В Arena-сессии её имя — `arena/<id>-vision`; переименовать или удалить её нельзя, работать только в ней.
- После слияния рабочая ветка удаляется. Если в ней остались неслитые коммиты, они сохраняются тегом `archive/<имя-ветки>`.
- `main` не переписывается: без force-push.

## Два контура кода

| Контур | Где | Статус |
|---|---|---|
| **Legacy-плеер** | `apps/web`, `apps/mobile`, `apps/desktop`, `services/api/src/*` (вне `platform/`) | Работает и поддерживается; новые функции не добавляются, кроме работ по дизайн-программе (ADR-0025) |
| **Платформа v2** | `services/api/src/platform/*`, `tools/platform-manager`, `compose.platform.local.yml` | Целевой продукт. Семейный и открытый режимы — экспериментальные (ADR-0023, ADR-0024) |

Изменения одного контура не должны ломать проверки другого: `npm run test:all` покрывает оба.

## Дизайн-программа

Требования и план — [`docs/design-program/`](docs/design-program/), решение — [ADR-0025](docs/adr/0025-vision-hybrid-design-program.md). Этапы A–G идут по порядку, каждый — отдельным коммитом с зелёными проверками. В `apps/web` нельзя ломать авторизацию, маршрутизацию, плеер, очередь, загрузку, библиотеку и офлайн; нельзя подменять реальные данные демонстрационными.

## Проверки перед PR

```bash
npm ci
npm run test:all         # API + клиенты + скрипты
npm run typecheck:api    # tsc для services/api
npm run check:api-types  # сгенерированные типы == OpenAPI
npm run build            # сборка web
```

Для мобильного клиента дополнительно: `cd apps/mobile && npm ci && npx tsc --noEmit`.

CI (`.github/workflows/ci.yml`) повторяет эти шаги и добавляет интеграцию платформы на PostgreSQL 16 + Redis + MinIO и API smoke. Публикация Pages идёт только с `main`. Зелёный CI не означает готовность беты — см. гейты в [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Что требует решения до кода

- **Публичный контракт API или модель данных** — сначала контракт (`docs/API.md`, OpenAPI) и, если решение спорное, ADR.
- **Безопасность, права, публичный доступ** — ADR и согласие владельца.
- **Продуктовый scope** — правка `docs/ROADMAP.md`.

Всё остальное — код и тесты, без предварительной документации.

## Документация

- Каталог — [`docs/INDEX.md`](docs/INDEX.md); новый или переименованный документ добавляется в него строкой.
- План и статус — `docs/ROADMAP.md`; решения — `docs/adr/`; операции — `docs/PLATFORM-OPERATIONS.md`; целевой дизайн — `docs/design/`; история — `docs/archive/`.
- `CHANGELOG.md` — запись для каждого изменения, заметного пользователю или владельцу.
- В документы не пишем номера CI-прогонов, ID артефактов, счётчики тестов и проценты готовности.
- Документы — коротко и по-русски; существующие английские runbook'и не переводить ради перевода.
- Гейты и приёмку отмечает владелец.

## Коммиты и PR

- Conventional Commits с областью: `feat`, `fix`, `docs`, `test`, `ci`, `chore`. Тема — что изменилось.
- Один PR — одна задача.
- В описании PR: что изменилось, как проверено, известные ограничения, миграция и откат (если есть).

## Секреты и данные

- В Git не попадают `.env*`, токены, пароли, сертификаты, пользовательские аудиофайлы, PII участников и каталоги `backups/`.
- Исключение: `apps/mobile/vision-release.p12` уже отслеживается — не удалять и не ротировать без решения владельца.
- Правила эксплуатации — [`docs/PLATFORM-OPERATIONS.md`](docs/PLATFORM-OPERATIONS.md), локальный сервер — [`docs/LOCAL-SERVER.md`](docs/LOCAL-SERVER.md).

## Структура репозитория

```
apps/web            SPA-плеер (React + Vite); семейный клиент для Pages — services/api/src/platform/family-web
apps/mobile         Expo-клиент Android/iOS (legacy)
apps/desktop        Tauri 2 плеер Windows/Linux (заморожен, ADR-0016)
apps/console        панель Vision Server (заморожена, ADR-0016)
packages/shared     общие типы и HTTP-клиент
services/api        API: legacy-ядро + platform/ (v2: PostgreSQL, очередь, радио)
tools/platform-manager  локальный менеджер Windows для семейного/открытого режима
scripts/            seed, бэкап, платформенные CLI, сборка Pages
docs/               INDEX.md — вход; adr/ — решения; design/ — целевой дизайн; archive/ — история
deploy/             примеры эксплуатации (observability)
```

## Полезные команды

```bash
npm run dev                   # Vite :5173, проксирует /api
npm run dev:api               # legacy API :4000 (только localhost)
npm run platform:local:status # состояние локального сервера v2
npm run build:pages           # сборка клиента для GitHub Pages
node scripts/platform-local.mjs --help
```
