// Private alpha client: no tokens or media URLs are persisted in browser storage.
const $ = id => document.getElementById(id);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let accessToken = null;
let activeAlbum = null;
let selection = 0;
const status = message => { $('status').textContent = message; };
function secureUrl(url) {
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
}
// Never send account passwords over plain HTTP outside this device.
const safeOrigin = secureUrl(new URL(location.href));
if (!safeOrigin) { $('login-button').disabled = true; status('Для входа требуется защищённое HTTPS-соединение.'); }


async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const response = await fetch(path, {
    method, cache: 'no-store', credentials: 'omit',
    headers: { ...(authenticated && accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const error = new Error(response.status === 401 ? 'Войдите снова: сессия завершилась.' : response.status === 404 ? 'Альбом недоступен: проверьте приглашение или попробуйте позже.' : 'Не удалось выполнить запрос. Попробуйте позже.');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function clearAlbum() {
  ++selection;
  activeAlbum = null;
  const audio = $('audio');
  audio.pause(); audio.removeAttribute('src'); audio.load();
  $('album-content').hidden = true;
  $('tracks').replaceChildren();
  $('album-title').textContent = '';
  $('album-artist').textContent = '';
  $('now-playing').textContent = 'Выберите трек';
}

function signOut() {
  accessToken = null;
  clearAlbum();
  $('account-id').textContent = '';
  $('welcome').textContent = '';
  $('album-panel').hidden = true;
  $('login-panel').hidden = false;
  $('login-form').reset();
}

async function play(track) {
  const currentSelection = ++selection;
  try {
    status('Подготавливаем трек…');
    const media = await request(`/api/v2/shared-albums/${encodeURIComponent(activeAlbum.id)}/tracks/${encodeURIComponent(track.id)}/media`);
    if (currentSelection !== selection) return;
    const url = new URL(media.url);
    if (!secureUrl(url) || url.username || url.password || (location.protocol === 'https:' && url.protocol !== 'https:')) throw new Error('Небезопасный адрес аудио.');
    const audio = $('audio');
    audio.src = url.href;
    $('now-playing').textContent = track.title;
    await audio.play();
    if (currentSelection === selection) status('');
  } catch (error) {
    if (currentSelection !== selection) return;
    status(error.message || 'Не удалось воспроизвести трек. Попробуйте ещё раз.');
    if (error.status === 401) signOut();
  }
}

async function openAlbum(id) {
  clearAlbum();
  if (!UUID.test(id)) { status('Проверьте идентификатор альбома.'); return; }
  const currentSelection = selection;
  try {
    status('Открываем альбом…');
    const album = await request(`/api/v2/shared-albums/${encodeURIComponent(id)}`);
    if (currentSelection !== selection) return;
    activeAlbum = album;
    $('album-title').textContent = album.title;
    $('album-artist').textContent = album.artistDisplay;
    for (const track of album.tracks) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'track';
      const title = document.createElement('span'); title.textContent = `${track.position}.  ${track.title}`;
      const icon = document.createElement('span'); icon.textContent = '▶'; icon.setAttribute('aria-hidden', 'true');
      button.append(title, icon); button.addEventListener('click', () => void play(track));
      li.append(button); $('tracks').append(li);
    }
    $('album-content').hidden = false;
    status('');
  } catch (error) {
    if (currentSelection !== selection) return;
    status(error.message || 'Не удалось открыть альбом.');
    if (error.status === 401) signOut();
  }
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!safeOrigin) { status('Для входа требуется защищённое HTTPS-соединение.'); return; }
  const form = event.currentTarget;
  const email = form.elements.email.value;
  const password = form.elements.password.value;
  $('login-button').disabled = true;
  status('Входим…');
  try {
    const session = await request('/api/v2/auth/login', { method: 'POST', body: { email, password }, authenticated: false });
    form.elements.password.value = '';
    // We deliberately do not retain a long-lived refresh token in the browser.
    // If revocation fails, refuse to establish the browser session.
    await request('/api/v2/auth/logout', { method: 'POST', body: { refreshToken: session.refreshToken }, authenticated: false });
    accessToken = session.accessToken;
    $('welcome').textContent = `Вы вошли как ${session.user.displayName}. Сессия действует до 15 минут.`;
    $('account-id').textContent = session.user.id;
    $('login-panel').hidden = true;
    $('album-panel').hidden = false;
    status('');
    const id = new URL(location.href).searchParams.get('album');
    if (id) { $('album-id').value = id; await openAlbum(id); }
  } catch (error) {
    form.elements.password.value = '';
    status(error.status === 401 ? 'Неверная почта или пароль.' : 'Не удалось войти. Проверьте доступность сервера.');
  } finally { $('login-button').disabled = false; }
});
$('logout').addEventListener('click', () => { signOut(); status('Вы вышли из приложения.'); });
$('album-form').addEventListener('submit', event => { event.preventDefault(); void openAlbum($('album-id').value.trim()); });
$('copy-id').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('account-id').textContent); status('ID аккаунта скопирован.'); }
  catch { status('Не удалось скопировать автоматически. Выделите и скопируйте ID.'); }
});
$('audio').addEventListener('error', () => { if (activeAlbum) status('Аудио недоступно. Выберите трек ещё раз, чтобы обновить ссылку.'); });
