# Документация Vision Audio

Вход в документацию. README в корне — презентация продукта.

**С чего начать:** [`../CONTRIBUTING.md`](../CONTRIBUTING.md) — как вносить изменения; [`ROADMAP.md`](ROADMAP.md) — план и статус; [`../SECURITY.md`](../SECURITY.md) — безопасность.

## Продукт и план

- [`PRODUCT.md`](PRODUCT.md) — видение, персоны, продуктовые границы и non-goals.
- [`ROADMAP.md`](ROADMAP.md) — единственная дорожная карта: фазы, следующие шаги, гейты, открытые решения.
- [`ROLES.md`](ROLES.md) — роли, гейты и системные промпты.
- [`ALBUM-UPLOAD-V2.md`](ALBUM-UPLOAD-V2.md) — альбомы с общей обложкой: требования и что реализовано.
- [`RADIO-GRID.md`](RADIO-GRID.md) — бумажная сетка эфира (прототип).
- [`research/SOUNDCLOUD-TEARDOWN.md`](research/SOUNDCLOUD-TEARDOWN.md) — разбор продукта-референса.

## Разработка

- [`DEVELOPMENT.md`](DEVELOPMENT.md) — зависимости, проверки, секреты.
- [`ARCHITECTURE.md`](ARCHITECTURE.md), [`API.md`](API.md) — текущая архитектура и контракт legacy API.
- [`adr/`](adr/) — архитектурные решения; индекс и шаблон — [`adr/README.md`](adr/README.md).
- [`design/`](design/) — целевой дизайн v2 (не текущий код); оглавление — [`design/README.md`](design/README.md).

## Дизайн-программа

- [`design-program/`](design-program/) — ТЗ владельца, аудит этапа A и этапы A–G для `apps/web`; решение — [ADR-0025](adr/0025-vision-hybrid-design-program.md).

## Локальный сервер и эксплуатация

- [`LOCAL-SERVER.md`](LOCAL-SERVER.md) — Windows-контур v2: технический, семейный и открытый режимы, флаги, лимиты, что проверено.
- [`PLATFORM-OPERATIONS.md`](PLATFORM-OPERATIONS.md) — backup/restore/rollback, миграция SQLite, наблюдаемость, ledger приёмки.
- [`PLATFORM-REHEARSAL.md`](PLATFORM-REHEARSAL.md) — пошаговая репетиция Stack Ready на ПК владельца.
- [`OWNER-CHECKLIST.md`](OWNER-CHECKLIST.md) — что требуется от владельца.
- [`RUNBOOK.md`](RUNBOOK.md) — операции legacy API; не инструкция для v2.

## Клиенты и поставка

- [`ANDROID.md`](ANDROID.md), [`DESKTOP.md`](DESKTOP.md) — legacy-клиенты; desktop заморожен (ADR-0016).
- [`RELEASES.md`](RELEASES.md), [`DOWNLOADS.md`](DOWNLOADS.md) — статус каналов и артефактов.
- README приложений: [`../apps/console/README.md`](../apps/console/README.md), [`../apps/mobile/README.md`](../apps/mobile/README.md), [`../apps/desktop/README.md`](../apps/desktop/README.md).

## Бета, права и приватность

- [`BETA-PLAN.md`](BETA-PLAN.md), [`BETA-CONSENT-TEMPLATE.md`](BETA-CONSENT-TEMPLATE.md), [`BETA-FEEDBACK-FORM.md`](BETA-FEEDBACK-FORM.md) — черновики; не приглашение и не утверждённые формы.
- [`INTERNAL-ALPHA-PLAN.md`](INTERNAL-ALPHA-PLAN.md) — план внутренней alpha с Windows-клиентом после Stack Ready.
- [`legal/CONSULTATION-BRIEF.md`](legal/CONSULTATION-BRIEF.md) — вопросы для юридической консультации.

## Репозиторий

- [`../CONTRIBUTING.md`](../CONTRIBUTING.md) — ветки, PR, проверки, правила документации.
- [`../AGENTS.md`](../AGENTS.md) — короткие правила для агентов.
- [`../SECURITY.md`](../SECURITY.md) — статус безопасности и канал сообщений об уязвимостях.
- [`../CHANGELOG.md`](../CHANGELOG.md) — журнал изменений.
- [`REPO-METADATA.md`](REPO-METADATA.md) — описание репозитория, topics, лицензия, social preview.
- [`../index.html`](../index.html) — демо плеера в одном файле; [`../main.html`](../main.html) — презентация проекта.

## Архив

- [`archive/`](archive/) — история: план v1, legacy-бэклог, прежние журналы и заметки. Не инструкции для работы.
