import { useState } from 'react';
import { apiBase, saveApiBase } from './api';
import { useAuth } from './state/auth';
import { Icon } from './ui';

/**
 * Экран входа (этап F, ТЗ §6.15): честная авторизация одно-владельческого
 * контура Vision Audio. Регистрация и восстановление пароля не имитируются —
 * прямо объясняется, что они относятся к платформе v2.
 */
export function Login() {
  const { login, busy } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState(apiBase());
  const [showServer, setShowServer] = useState(Boolean(apiBase()));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      if (showServer) saveApiBase(server.trim());
      await login(password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось войти');
    }
  };

  return (
    <div className="login">
      <div className="login__glow" aria-hidden="true" />
      <div className="login__shell">
        <aside className="login__editorial" aria-label="О продукте">
          <div className="login__brand">
            <span className="brand__mark brand__mark--lg">
              <Icon name="logo" size={30} />
            </span>
            <span>
              <strong>Vision</strong>
              <em>audio</em>
            </span>
          </div>

          <p className="creator-eyebrow">VISION · Feel the Frequency</p>
          <h1>
            Ваша музыка.
            <br />
            Только ваша.
          </h1>
          <p className="login__lead">
            Личная медиатека, «Моя волна», студия загрузки с пиками волны, плейлисты и приватные
            ссылки. Без рекламы и чужих рекомендаций.
          </p>

          <ul className="login__features">
            <li>
              <Icon name="wave" size={16} /> Персональная очередь «Моя волна» по настроению и жанрам
            </li>
            <li>
              <Icon name="upload" size={16} /> Студия релиза: drag &amp; drop, обложки и пики волны
            </li>
            <li>
              <Icon name="share" size={16} /> Одноразовые приватные ссылки с лимитом и отзывом
            </li>
            <li>
              <Icon name="download" size={16} /> Офлайн-копии в браузере и DSP-эквалайзер
            </li>
          </ul>
        </aside>

        <main className="login__card">
          <div className="login__cardHead">
            <p className="creator-eyebrow">Авторизация</p>
            <h2>Войти в библиотеку</h2>
            <p className="muted">Введите пароль вашего сервера Vision Audio.</p>
          </div>

          <form className="login__form" onSubmit={submit}>
            <label className="field">
              <span>Пароль</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoFocus
                autoComplete="current-password"
                placeholder="••••••"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'login-error' : undefined}
              />
            </label>

            {error && (
              <div className="login__error" id="login-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="btn btn--primary btn--block btn--lg"
              disabled={busy || !password}
              aria-busy={busy}
            >
              {busy ? 'Проверяем…' : 'Войти в библиотеку'}
            </button>
          </form>

          <button
            type="button"
            className="login__toggle"
            aria-expanded={showServer}
            onClick={() => setShowServer((value) => !value)}
          >
            {showServer ? 'Скрыть адрес сервера' : 'Подключиться к другому адресу API'}
          </button>

          {showServer && (
            <label className="field">
              <span>Адрес API</span>
              <input
                value={server}
                onChange={(event) => setServer(event.target.value)}
                placeholder="например, https://music.example.com"
                inputMode="url"
              />
              <small>Оставьте пустым, если клиент открыт с того же домена, что и сервер.</small>
            </label>
          )}

          <div className="login__boundary" role="note">
            <strong>Регистрация и сброс пароля</strong>
            <p>
              Этот веб-клиент работает с одно-владельческим сервером по общему паролю
              (<code>VISION_PASSWORD</code>, для локального демо — <code>vision</code>). Самостоятельная
              регистрация по почте и коду приглашения доступна в контуре платформы v2.
            </p>
          </div>
        </main>
      </div>

      <footer className="login__foot">Vision Audio · web · android · ios · windows · linux</footer>
    </div>
  );
}
