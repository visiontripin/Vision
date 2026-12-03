# AGENTS.md

Короткие правила работы в репозитории. Подробности — [`CONTRIBUTING.md`](CONTRIBUTING.md) и [`docs/INDEX.md`](docs/INDEX.md).

## Ветки

- `main` — только через PR с зелёным CI.
- Рабочая ветка одна. В Arena-сессии это `arena/<id>-vision`; её нельзя переименовать или удалить, работать только в ней.
- Слитые ветки удаляются. Неслитые коммиты перед удалением сохраняются тегом `archive/<имя-ветки>`.

## Проверки перед коммитом

```bash
npm ci
npm run test:all && npm run typecheck:api && npm run check:api-types && npm run build
```

Мобильный клиент: `cd apps/mobile && npm ci && npx tsc --noEmit`.

## Документы

- План и статус — [`docs/ROADMAP.md`](docs/ROADMAP.md); решения — [`docs/adr/`](docs/adr/); операции — [`docs/PLATFORM-OPERATIONS.md`](docs/PLATFORM-OPERATIONS.md).
- Не переносить в документы номера CI-прогонов, ID артефактов, счётчики тестов и проценты готовности. Доказательства — в GitHub Actions и `CHANGELOG.md`.
- Новый документ — строка в `docs/INDEX.md`. История и отменённые планы — `docs/archive/`.
- Гейты и приёмку за владельца не отмечать.
- Дизайн-программа — [`docs/design-program/`](docs/design-program/): ТЗ, аудит, этапы A–G (ADR-0025).

## Границы

- Секреты, `.env*`, `backups/`, пользовательские аудиофайлы и PII — не в Git. `apps/mobile/vision-release.p12` не удалять и не ротировать.
- Регистрация, загрузки и публичный доступ по умолчанию выключены. Открытый режим — явное решение владельца ([ADR-0024](docs/adr/0024-open-platform-default-and-creator-mode.md)).
- Не удалять и не откатывать данные, тома и контейнеры владельца. Перед обновлением — резервная копия.
- В песочнице нет Docker, Redis, PostgreSQL и ffmpeg: проверяем кодом и тестами (PGlite). Ручные проверки — на ПК владельца.

## Шаблон задачи

Роли · Контекст · Вход → выход · Критерии приёмки (Given/When/Then) · Не делать · Тесты.
