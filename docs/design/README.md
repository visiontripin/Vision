# Целевой дизайн Vision Audio v2

Здесь описано, к чему идём в фазах Ф1–Ф5. Это **не описание текущего кода**: реализация может отличаться, а часть разделов ещё не начата. Фактический контракт сегодня — `GET /api/v2/openapi.json`, фактическая схема — `services/api/src/platform/migrations/`.

Расхождение дизайна с кодом — повод для ADR, а не для молчаливой правки.

| Документ | О чём |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Компоненты, стек, потоки данных |
| [`DATA-MODEL.md`](DATA-MODEL.md) | Таблицы и связи |
| [`API-CONTRACTS.md`](API-CONTRACTS.md) | Целевые маршруты `/api/v2` |
| [`RECSYS.md`](RECSYS.md) | Сигналы, ранжирование, cold start, оценка качества |
| [`RADIO.md`](RADIO.md) | Движок эфира, сегменты, ведущие, контент |
| [`RIGHTS-AND-SAFETY.md`](RIGHTS-AND-SAFETY.md) | Публикация UGC, takedown, реклама, безопасность |
| [`MONETIZATION.md`](MONETIZATION.md) | Промо, реклама, лейбл, подписка |
| [`METRICS.md`](METRICS.md) | События, продуктовые и технические метрики |
| [`RISKS.md`](RISKS.md) | Риски и ответы |
| [`QUALITY-GATES.md`](QUALITY-GATES.md) | Специфичные гейты и тестовая пирамида |

Источник: `docs/ROADMAP-v2.md` (версия 2.0-draft от 2026-11-12). Файл выведен из рабочего набора: содержание распределено между этими документами и [`../ROADMAP.md`](../ROADMAP.md).

Дизайн-программа интерфейса — отдельный раздел: [`../design-program/`](../design-program/).
