# Модель данных


> **Целевой дизайн, не текущий код.** Здесь описано то, к чему идём в фазах Ф1–Ф5; реализация может отличаться.
> Фактический контракт сегодня — `GET /api/v2/openapi.json` (`services/api/src/platform/openapi.js`), фактическая схема — `services/api/src/platform/migrations/`.
> Источник: `docs/ROADMAP-v2.md` (версия 2.0-draft от 2026-11-12), раздел §6. Расхождение с кодом — повод для ADR, а не для молчаливой правки.

Ключевые таблицы (сокращённо, только новые/изменённые). Полная схема — в миграциях.

## Пользователи и артисты

**users:** `id uuid PK`, `email citext UNIQUE`, `password_hash`, `display_name`, `avatar_url`, `role` (listener / artist / moderator / admin), `status` (active / blocked / deleted), `locale`, `country`, `city`, `totp_secret`, `created_at`, `last_seen_at`.

**artist_profiles:** `user_id uuid PK → users`, `stage_name`, `bio`, `links jsonb`, `verified`, `rights_confirmed_at`, `offer_version`, `stats jsonb` (кэш: plays, listeners, retention), `pronunciation_dict jsonb`.

**follows:** `follower_id`, `artist_id`, `created_at`, PK (follower_id, artist_id).

## Каталог и права

**tracks:** `id uuid PK`, `owner_id → users`, `title`, `artist_display`, `album`, `genre`, `mood text[]`, `duration`, `sha256`, `size`, `visibility` (private / unlisted / public), `status` (quarantine / in_review / published / rejected / taken_down), `fingerprint jsonb`, `embedding vector(512)`, `plays`, `likes`, `created_at`, `published_at`.

**track_variants:** `id`, `track_id`, `codec`, `bitrate`, `url`, `is_hls`.

**rights_claims:** `id`, `track_id`, `claimant`, `evidence_url`, `status` (open / accepted / rejected / counter_notice), `created_at`, `resolved_at`, `sla_due_at`.

**moderation_queue:** `id`, `track_id`, `reason`, `auto_score`, `assignee_id`, `decision`, `decided_at`.

## События и вкус

**play_events:** `id bigserial`, `user_id`, `track_id`, `session_id`, `kind` (start / 30s / finish / skip_early / repeat), `position`, `duration`, `source` (wave / library / playlist / share / promo), `device`, `ip_hash`, `created_at`.

**taste_profiles:** `user_id PK`, `centroid vector(512)`, `genre_weights jsonb`, `mood_weights jsonb`, `artist_affinity jsonb`, `fatigue jsonb`, `updated_at`.

## Эфир

**radio_sessions:** `id`, `user_id`, `started_at`, `mood`, `context jsonb`.

**radio_schedule:** `id`, `session_id`, `position`, `segment_type` (music / host / quiz / lifehack / weather / news / jingle / ad / promo), `ref_id`, `audio_url`, `duration`, `mix jsonb` (duck_db, fade_in_ms, fade_out_ms, lufs), `script_id`, `expires_at`.

**radio_scripts:** `id`, `kind`, `template`, `variables jsonb`, `tone`, `active`.

**tts_cache:** `hash PK`, `voice`, `text`, `audio_url`, `duration`, `cost`, `created_at`.

**quizzes:** `id`, `question`, `options jsonb`, `correct_index`, `explanation`, `tags text[]`.

**quiz_answers:** `id`, `quiz_id`, `user_id`, `correct`, `ms`, `created_at`.

**content_cards:** `id`, `kind`, `body`, `source`, `geo jsonb`, `valid_until`, `fact_checked`.

## Деньги

**ad_campaigns:** `id`, `advertiser_id`, `kind`, `budget`, `spent`, `targeting jsonb`, `frequency_cap`, `erid`, `ord_contract_id`, `status`.

**ad_impressions:** `id`, `campaign_id`, `user_id_hash`, `session_id`, `slot_id`, `erid`, `played_ratio`, `created_at`.

**promo_campaigns:** `id`, `artist_id`, `track_id`, `budget`, `spent`, `bid`, `cap_per_user`, `starts_at`, `ends_at`, `status`.

**billing_accounts:** `id`, `user_id`, `balance`, `currency`.

**invoices:** `id`, `account_id`, `amount`, `kind`, `external_id`, `status`, `created_at`.

**label_contracts:** `id`, `artist_id`, `terms jsonb`, `royalty_rate`, `signed_at`, `status`.

**royalty_ledger:** `id`, `contract_id`, `period`, `amount`, `breakdown jsonb`.

**Индексы минимум:** `tracks(owner_id, status)`, `tracks(visibility, published_at)`, `play_events(user_id, created_at)`, `play_events(track_id, kind)`, `radio_schedule(session_id, position)`, `ad_impressions(campaign_id, created_at)`, векторный индекс на `tracks.embedding`.
