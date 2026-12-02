# Дорожная карта разработки Vision Audio v2

**Срез:** 2026-12-01 (Windows restore синтетического аудио по журналу владельца; живой backend upload-тест в CI; подробности в [заметках](PROJECT-NOTES.md))
**Целевой продукт:** платформа независимой музыки v2, а не личная библиотека.
**Первая тестовая среда:** Windows 10/11, локальный Docker Desktop + WSL2.
**Статус:** серверный backend-контур Ф1–Ф3 существенно реализован и прошёл исторические hosted CI-интеграции на PostgreSQL/Redis/S3; follow-up добавил local backup/restore CLI и runbook, SQLite inventory и importer (dry-run/apply, SHA-256-идемпотентность, automated-тесты), synthetic full-pipeline E2E, базовые API metrics/logs, turnkey rehearsal runbook (`docs/PLATFORM-REHEARSAL.md`) и пример alert-правил (`deploy/observability/prometheus-alerts.example.yml`). Stack Ready и готовность к бете не приняты: полная проверка восстановления с медиа, реальные PG16/Redis/MinIO pipeline E2E и внешние legal/owner gates открыты. Подробное evidence-разделение — в [`ROADMAP-v2.md`](ROADMAP-v2.md), operational-рецепты — в [`PLATFORM-OPERATIONS.md`](PLATFORM-OPERATIONS.md), ограничения набора — в [`BETA-PLAN.md`](BETA-PLAN.md).

## Точка остановки и процент

> **Готовность к закрытой бете: 0%.** Общий процент выполнения не пересчитан после backend-first прохода ADR-0021: прежние оценки 16% / 29% устарели и не должны использоваться как текущие.

Серверные контракты Ф1–Ф3 реализованы существенно дальше, чем показывали прежние проценты: account/owner APIs, квоты, приватное S3-хранилище, queue/worker/ingest, moderation/rights endpoints, privacy-minimal events, детерминированные рекомендации/offline evaluation, radio APIs и voice/TTS cost path существуют и проходят автоматические проверки. GitHub CI также проверяет PostgreSQL 16 + pgvector, Redis/BullMQ, S3-compatible storage, API smoke и Android TypeScript.

**Это не означает приёмку:** локальный Docker/Windows-контур и backup/restore CLI проверены владельцем только на пустой библиотеке в изолированном контуре; полноценные recovery и rollback остаются открытыми; новый E2E — synthetic PGlite/fake-storage, не реальный PostgreSQL 16 + Redis + MinIO rehearsal. Нет реального fingerprint/TTS поставщика, подключённого сайта, полного пользовательского E2E, завершённого legal/privacy процесса, production-операций и утверждённого Go решения. Регистрация/загрузки выключены в локальном контуре; UGC непубличен. Техническая реализация не разрешает запуск.

## Состояние фаз

| Фаза | Текущий статус | Где остановились |
|---|---|---|
| **Ф0 — стабилизация и pivot** | Частично завершена | Направление v2 и продуктовые документы зафиксированы. Открыты legal/privacy review, решение по правам на UGC и продуктовый go/no-go. |
| **Ф1 — мультипользовательская платформа** | Backend реализован частично и CI-интегрирован; фаза не принята | Есть PostgreSQL migrations 001–011, account/owner APIs, quotas/uploads, private S3, outbox/BullMQ/worker/ingest, moderation/rights APIs и catalog API. Добавлены local PG/MinIO/Redis backup/restore-команды, SQLite inventory и importer, synthetic full-pipeline E2E, rehearsal runbook и пример observability alert-правил. Открыты owner-run Windows recovery rehearsal (runbook §A/B), importer rehearsal/cutover (§E), live Redis verification и policy/load review (§C), observability wiring (§D), anti-fraud, real fingerprint, legal process, v2 UI, production observability и приёмка владельцем. |
| **Ф2 — вкус и рекомендации** | Backend foundations реализованы, продуктовые KPI не приняты | Есть privacy-minimal events, deterministic recommendations и offline evaluator; pgvector schema/vector scoring подключены. Нет pipeline генерации embeddings и taste profiles, оценки на контрольных профилях и cold-start/product UI. |
| **Ф3 — «Моя волна» и радио** | Backend foundations реализованы, пользовательский эфир не принят | Есть private radio sessions/schedule/feedback и provider-neutral voice/TTS cache/cost APIs. Нет реального TTS поставщика, клиентского sequencer/player, редакционного runtime и проверенной эфирной аналитики. |
| **Ф4 — промо, монетизация и лейбл** | Не начиналась | Заблокирована правовым решением и требованиями маркировки/биллинга. |
| **Ф5 — масштабирование и рост** | Не начиналась | Зависит от готовых и принятых Ф1–Ф3 и подтверждённой ценности продукта. |

### Текущее покрытие Ф1 и оставшиеся условия

- **Identity/ownership:** owner-scoped account/token APIs и проверки владения есть; email confirmation/invitations, OAuth/passkey и 2FA отсутствуют.
- **Postgres/Recovery:** отдельный pool и migrations 001–008; hosted run [#43851825546](https://github.com/visiontripin/Vision/actions/runs/43851825546) прошёл на PostgreSQL 16 + pgvector, включая upgrade 001–007 → 008 с историческими дубликатами `play_30s`, проверку persisted playback ingestion/revocation и health с требуемой версией; на текущем tip ветки (`113a9cf`) зелёный и прогон [#44688680838](https://github.com/visiontripin/Vision/actions/runs/44688680838) (Platform integration). Сейчас добавлены local PG/MinIO/Redis backup/restore CLI, manifest/hash checks и recovery recipes, но Docker в текущем workspace отсутствует; изолированное восстановление на Windows прошло по журналу владельца, включая тестовый MP3, запись в БД, подписанную ссылку, хеш и декодирование; воспроизведение клиентом, реальная пользовательская загрузка, rollback и перенос SQLite-данных не проверены; read-only inventory и importer (`scripts/platform-sqlite-import.mjs`) существуют, но importer не отрепетирован на одноразовом PG16/MinIO и не имеет cutover approval.
- **Storage/upload/ingest:** есть quota reservation, private S3 adapter, signed media URLs, outbox/BullMQ/DLQ, idempotent quarantine ingest и transcode. [CI #46826523845](https://github.com/visiontripin/Vision/actions/runs/46826523845) проверил регистрацию, реальную загрузку и обработку синтетического аудио с PostgreSQL/Redis/MinIO/FFmpeg до ручной модерации и получения файла. В [CI #46827559296](https://github.com/visiontripin/Vision/actions/runs/46827559296) outbox, реальная очередь BullMQ/Redis и worker с FFmpeg также прошли в этом сценарии. Квота назначалась через БД; назначение квот, отдельный процесс worker-start и клиентский E2E остаются открытыми. Локальные uploads выключены, CDN/lifecycle/production provider не утверждены.
- **Fingerprint/moderation/rights:** provider-neutral fail-closed adapter и moderation/rights/takedown APIs есть; реального fingerprint поставщика, moderator UI, legal-approved policies и назначенного владельца жалоб нет. `not_configured` не означает `clear`.
- **Artist/catalog:** backend profile/catalog APIs есть; site v2 и публичный контент отсутствуют.
- **Tests/operations:** `npm run test:all` прошёл на текущей ветке (API 274 pass/5 integration skips, local 145 pass, scripts 35 pass), вместе с `typecheck:api` и `check:api-types`; добавлены synthetic HTTP pipeline E2E, operational metrics/log/health и PGlite-тесты importer'а. Production observability/alarms, runbook owner review, полный Docker backup/restore/rollback с непустыми данными и Windows real-service end-to-end не пройдены — turnkey-шаги есть в `docs/PLATFORM-REHEARSAL.md`.

Схема данных и зелёный CI не закрывают фазовый acceptance gate: каждый блок должен пройти оставшиеся продуктовые, юридические и operational-проверки.

## Новый приоритет — частный альбом для супруги

Владелец попросил как можно быстрее получить работающий частный сценарий «загрузить альбом с обложкой → отправить ссылку → прослушать». Радио, рекомендации и остальные большие функции откладываются; допустимы честные анимированные заглушки. [ADR-0023](adr/0023-private-family-first.md) разрешает делать узкий v2 UI до полного Stack Ready, не объявляя gate или публичный UGC принятыми. Защищённая сеть, права на контент и реальные проверки остаются обязательными. Это смена приоритета, а не отказ от будущих аккаунтов и загрузки всеми пользователями.

Решение: супруга слушает в браузере со своего аккаунта и дома, и удалённо. Рабочий сервер выключается после 17:00; домашний пока не развёрнут. Подготовлены экспериментальные страницы слушателя и владельца для нескольких аудиофайлов, маршруты доступа по аккаунту и выдачи обработанного аудио: они по-прежнему выключены при обычном запуске, не составляют пользовательский продукт и не решают сетевой доступ. Порядок: (1) спроектировать закрытую сеть и доступ аккаунта; (2) собрать минимальный v2 интерфейс и сквозную загрузку альбома/обложки в приватный контур; (3) сделать выдачу и отзыв доступа и реальное воспроизведение на устройстве слушателя; (4) проверить Windows EXE, сохранность данных и восстановление. До этого ссылка на готовый пользовательский сервис отсутствует.

## Ориентир сроков полного продукта (оценка, не обязательство)

По состоянию на 1 декабря 2026 года точная дата открытия неизвестна: нет измеренной скорости выполнения и ещё не проверены критические сценарии на целевом Windows-сервере. При регулярной разработке и доступности владельца грубый ориентир — **3–8 недель до внутренней альфы** и **2–4 месяца до ограниченной внешней беты**. Полный объём дорожной карты, включая развитое радио и рекомендации, может потребовать **4–8 месяцев или больше**. Интервалы могут существенно увеличиться из-за юридической проверки, безопасности, сетевого доступа и восстановления; не являются обещанием и пересматриваются после первого клиентского E2E и операционной приёмки. Агент не работает между обращениями самостоятельно.

## Альбомы с общей обложкой — новое требование

- [~] Поддержать загрузку пользователем нескольких треков как альбома с порядком и общей обложкой; критерии, ограничения и план в [ALBUM-UPLOAD-V2.md](ALBUM-UPLOAD-V2.md). Добавлены предварительные проверки, миграция 009 для приватных черновиков с упорядоченными связями и внутренняя транзакционная функция создания. Экспериментальные owner-only HTTP create/list/get/delete черновиков доступны только тестовой программной опцией, в обычном запуске отключены; идемпотентность, полноценная изоляция обработки изображений и готовый интерфейс отсутствуют; публикация альбомов не реализована. Текущее поле album — только текст, готовой функции нет. Экспериментальные HTTP-операции с реальным PostgreSQL проверены в [CI #46831130875](https://github.com/visiontripin/Vision/actions/runs/46831130875).
- [ ] Проработать частичную модерацию, квоты, безопасность обложек, миграцию, приватность и E2E до публичного запуска.

## Ближайший порядок работ

1. **Локальный Windows-контур: частично проверен.** По [`BETA-WINDOWS-LOCAL.md`](BETA-WINDOWS-LOCAL.md) запустить PostgreSQL 16 + pgvector, Redis, private S3, миграции 001–008, API и worker; проверить повторный запуск, loopback-only ports, backup/restore и процедуру восстановления. Владелец подтвердил health, пустой backup и изолированное восстановление; остаются повторный запуск, проверка непустых данных и rollback. Это backend smoke, не сайт.
2. **Закрыть операционные пробелы Ф1 по `docs/PLATFORM-REHEARSAL.md`:** backup/restore/rollback rehearsal (§A/B), live Redis verification и policy/load review rate-limit (§C), SQLite importer rehearsal на одноразовом контуре и отдельный cutover gate (§E), observability wiring и incident drill (§D), подпись владельца (§F); назначить владельцев alerting/runbook review, отдельную anti-fraud работу и выбрать production storage; тестовые MinIO image/endpoint не считать production решением.
3. **Закрыть права и moderation operations:** legal-approved terms, human complaint/takedown/appeal ownership, SLA и тест end-to-end изолированного ingest → moderation → rights-aware decision. До этого не открывать внешние регистрации/загрузки и не публиковать пользовательские треки.
4. **Дополнить Ф2:** embeddings/pgvector retrieval и offline metrics на контрольных профилях; сохранить privacy-minimal events и не выдавать `not_configured` fingerprint за чистый результат.
5. **Дополнить Ф3:** radio transport/player, editorial runtime, playback/event analytics и выбранный TTS provider/cost limits — только после отдельного решения владельца.
6. **Пройти Stack Ready gate (ADR-0021):** выполнить `docs/PLATFORM-REHEARSAL.md` на машине владельца (rehearsal B–E, подпись F), перенести результаты в `docs/PLATFORM-OPERATIONS.md` §5; проверить API/security, реальные PG миграции и recovery, storage/takedown, queue retry/idempotency/DLQ, ingest/moderation, recsys/radio integration, CI smoke, production observability/alerts и runbook owner review; gate требует явной приёмки владельцем.
7. **После принятия gate подключать v2 UI:** listener-каталог/прослушивание, artist onboarding/submission/status, moderation UI и radio/recsys; E2E только на разрешённом синтетическом/тестовом контенте. Затем собрать client `.exe` для v2 по [`ADR-0022`](adr/0022-v2-windows-alpha-installers.md).
8. **Закрытая внутренняя alpha на одном сервере и клиентских ПК:** подготовить server setup `.exe`, выбрать LAN/VPN, проверить TLS и client-to-storage flow, затем пройти сценарии артиста/слушателя через client `.exe`. Упаковка и проверка на Windows — после Stack Ready; подробный план — [`INTERNAL-ALPHA-PLAN.md`](INTERNAL-ALPHA-PLAN.md). Это не внешняя бета.
9. **Позже — внешняя закрытая бета:** только после legal/privacy/consent review, процесса жалоб, операционных тестов и отдельного Go решения; текущая когорта — 0.
10. **Ф4–Ф5:** промо/монетизация/лейбл и масштабирование — после подтверждённой ценности и правового/финансового дизайна.

Календарные даты не назначены: остаются owner-run Windows, юридическая консультация, операционная приёмка и решения по production-провайдерам.

## Beta go/no-go

Перед внешними участниками должны одновременно выполняться все условия:

- [ ] письменная legal/privacy проверка, выбранная юрисдикция и утверждённые условия;
- [ ] владелец жалоб, takedown/appeal-процесс и безопасный приватный канал feedback;
- [ ] сайт подключён к v2 API, а регистрация и доступ ограничены приглашёнными;
- [ ] upload → quarantine → moderation → publication → catalog протестирован; неподтверждённый контент остаётся закрытым;
- [ ] PostgreSQL, storage, очереди, backups/restore и Windows runbook проверены на целевом контуре;
- [ ] security/permission/IDOR/E2E smoke пройден, секреты и данные участников не попадают в Git;
- [ ] участники дали актуальное согласие, их количество зафиксировано без хранения PII в репозитории.

До закрытия этих пунктов: **не объявлять бету готовой, не приглашать внешнюю когорту, не выставлять API в интернет и не принимать пользовательскую музыку.**

## Состояние ветки и уборка

**2026-11-24:** работа ветки `arena/3e05af70-vision` интегрирована в `main` через PR #37 (все CI-проверки зелёные), после чего параллельная ветка удалена. Активных веток, кроме `main` и рабочей ветки сессии, нет; дальнейший порядок работ — через PR по [`CONTRIBUTING.md`](../CONTRIBUTING.md). Журналы [`WORKSPACE-RECOVERY-LOG.md`](WORKSPACE-RECOVERY-LOG.md) и [`BRANCH-CLEANUP-AUDIT.md`](BRANCH-CLEANUP-AUDIT.md) остаются историческими записями своего времени.

README остаётся презентацией продукта; технические детали собраны в Markdown-документации. Актуальное состояние ветки, backend checkpoint и открытые гейты описаны в [`ROADMAP-v2.md`](ROADMAP-v2.md) и [`BETA-PLAN.md`](BETA-PLAN.md).

**Семейная альфа — текущая разработка:** экспериментальные обложки и same-origin передача загрузок/аудио добавлены под выключенными флагами. Ещё обязательны успешная сквозная проверка с PostgreSQL/MinIO и FFmpeg, автоматическое создание двух аккаунтов и квоты в Windows-интерфейсе, безопасный HTTPS-доступ извне, проверка настоящими браузерами и приёмка Windows пользователем. Тестовая упаковка не является готовым семейным сервером.

**Аккаунты:** пользователи создают свои аккаунты сами, по собственному действию; автоматическое создание двух заранее заданных аккаунтов не планируется. Форма самостоятельной регистрации добавлена в экспериментальный интерфейс. Включение закрытой регистрации, контроль приглашений/квот и безопасное управление сервером ещё требуют реализации и проверок.

**Проверка фундамента:** CI 46849962534 прошёл сквозную интеграцию частных загрузок/аудио и добровольной регистрации по одноразовому коду с квотой. Это DOM-эмулятор и изолированный Linux-стек, не приёмка браузера или Windows. До готовой сборки остаются интерфейс выдачи/отзыва приглашений, управляемое включение семейного режима в EXE, HTTPS и сетевой доступ, а также реальное тестирование на Windows и устройствах слушателей.

**Локальный семейный режим:** добавлены явный запуск только на loopback и окно выдачи одноразового кода в тестовом менеджере, без принудительного создания аккаунтов. В CI добавлена проверка реального Docker-контура и резервной копии. Проверка ожидает результата; безопасный доступ извне, реальный браузер и эксплуатационная приёмка на Windows остаются обязательными.

**Восстановление управления:** после повторного входа владелец может открыть список черновиков и заново выдать либо отозвать доступ. Добавлен локальный журнал операций без секретов. Для версии `2a3d22e` проверка Docker и упаковка Windows прошли; новые изменения ещё проверяются, удалённый защищённый доступ не готов.

**Реальный браузер:** подготовлена проверка Chromium с двумя независимыми браузерными сессиями и синтетическими данными в одноразовом контуре. Результат CI ожидается. HTTPS для внешнего слушателя, согласованный способ безопасного сетевого подключения и проверка пользователем на Windows остаются открытыми.

**Реальный Chromium:** CI 46856686145 прошёл две самостоятельные регистрации, загрузку альбома с двумя треками и обложкой, воспроизведение и отзыв доступа в изолированном Linux-контуре; Windows-упаковка и self-test прошли. Это ещё не проверка семейного доступа извне или работы GUI на пользовательском ПК. Для следующего этапа необходим выбор: частная сеть с клиентом у слушателя либо защищённый HTTPS-туннель с зависимостью от внешнего провайдера и отдельной проверкой защиты.

**Единый адрес Pages:** владелец уточнил, что супруга должна открывать `https://visiontripin.github.io/Vision/` на iPhone без VPN-приложения. Подготовлена выключенная интеграция семейного клиента с закреплённым HTTPS-origin и ограниченным CORS; при отсутствии адреса текущий сайт не меняется. Ещё нужны безопасный HTTPS-туннель к Windows-ПК, защита публичной границы, реальная междоменная проверка, настройка/проверка iPhone и публикация в Pages. GitHub Pages статичен и сам сервером не является.
