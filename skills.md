# Skills & Engineering Capabilities — Vision Audio

Этот документ фиксирует уже имеющиеся навыки проекта **Vision Audio** и новые инженерные скиллы, адаптированные из репозитория [affaan-m/ECC](https://github.com/affaan-m/ECC).

---

## 1. Имеющиеся навыки проекта (Vision Audio)

### Аудио и медиа-движок
- **Клиентский анализ аудио (`apps/web/src/audio.ts`)**: декодирование через Web Audio API (`decodeAudioData`), расчёт длительности и построение 320 RMS-пиков для визуализации волны (`Waveform`), разбор имён файлов (`Artist - Title`, нумерация треков).
- **Управление очередью и воспроизведением (`apps/web/src/state/player.tsx`)**: очередь треков, shuffle, repeat (`off` / `all` / `one`), сохранение позиции и громкости в `localStorage`, «Продолжить слушать».
- **Офлайн-кэширование (`apps/web/src/offline.ts`)**: хранение аудио-копий в Cache Storage с адресацией по `sha256` и LRU-вытеснением при превышении лимита.
- **Локальный режим (`apps/web/src/local/`)**: автономная работа библиотеки, плейлистов, лайков и статистики без бэкенда.

### Интерфейс и платформа
- **Порталы и оверлеи (`NowPlaying.tsx`, `TrackList.tsx`)**: полноэкранный плеер и контекстные меню рендерятся через React Portal в `document.body` поверх `overflow: hidden` списков.
- **Глубокие ссылки и шаринг (`deep-link.ts`, `embed.test.ts`, `ShareModal.tsx`)**: разбор deep-link URL, oEmbed/embed-плеер, системный диалог шаринга.
- **Умные плейлисты (`smart-form.ts`, `SmartPlaylistForm.tsx`)**: конструктор правил фильтрации треков с валидацией.
- **Десктоп-мост и обновления (`desktop.ts`, `updates.ts`, `UpdateBanner.tsx`)**: интеграция с Tauri и проверка манифеста обновлений.

---

## 2. Новые скиллы из ECC (`affaan-m/ECC`)

### `tdd-workflow` (Test-Driven Development)
- **Источник**: `ECC/skills/tdd-workflow`, `ECC/AGENTS.md`
- **Применение в проекте**:
  - Новая функциональность (включая **Менеджер звуковых эффектов** в `apps/web/src/effects.ts`) проектируется через чистые функции и покрывается модульными тестами (`apps/web/src/effects.test.ts`) на базе `node:test` и `tsx`.
  - Проверка граничных случаев: клампинг значений, сброс к значениям по умолчанию, сериализация/десериализация настроек.

### `frontend-patterns` (React & State Architecture)
- **Источник**: `ECC/skills/frontend-patterns`
- **Применение в проекте**:
  - Разделение чистой бизнес-логики/DSP-конфигурации (`effects.ts`) и UI-компонента (`EffectsModal.tsx`).
  - Использование композиции, мемоизации и предсказуемого управления состоянием без побочных эффектов в рендере.

### `frontend-a11y` (Accessibility)
- **Источник**: `ECC/skills/frontend-a11y`
- **Применение в проекте**:
  - Вкладки менеджера эффектов используют семантику `role="tablist"`, `role="tab"`, `aria-selected`, `role="tabpanel"`.
  - Все ползунки, чекбоксы и кнопки снабжены `aria-label` и подсказками для клавиатурной навигации (включая `Escape` для закрытия модального окна).

### `coding-standards` & `immutability`
- **Источник**: `ECC/skills/coding-standards`, `ECC/AGENTS.md`
- **Применение в проекте**:
  - Иммутабельные обновления состояния эффектов (`{ ...state, echo: value }`) вместо мутаций.
  - Строгая типизация TypeScript для всех DSP-параметров, пресетов эквалайзера и настроек сведения.

### `security-first` (Input Validation & Safe Persistence)
- **Источник**: `ECC/AGENTS.md`, `ECC/the-security-guide.md`
- **Применение в проекте**:
  - Безопасное чтение и валидация сохранённых настроек эффектов из `localStorage`: защита от битого JSON, `NaN`, `Infinity` и выхода значений за допустимые диапазоны.

### `verification-loop` (Continuous Verification)
- **Источник**: `ECC/skills/verification-loop`
- **Применение в проекте**:
  - После каждого изменения запускается `npm run test:local` и сборка `npm run build` для подтверждения отсутствия регрессий.
