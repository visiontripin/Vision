// Private alpha client: no tokens or media URLs are persisted in browser storage.
const $ = id => document.getElementById(id);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let accessToken = null;
let activeAlbum = null;
let currentTrackId = null;
let selection = 0;
let currentUser = null;
let uploadState = null;
let uploading = false;
// Pages builds replace this exact constant with a repository-pinned HTTPS
// origin; the local build always uses the current server. Never read the
// backend from a query string, invitation or arbitrary localStorage value.
const backendOrigin = location.origin;
const apiUrl = path => backendOrigin === location.origin ? path : new URL(path, backendOrigin).href;
let coverObjectUrl = null;
const listCoverUrls = new Set();
let listGeneration = 0;
function clearListCovers() { ++listGeneration; for (const url of listCoverUrls) URL.revokeObjectURL(url); listCoverUrls.clear(); }
let draftCursor = null;
let sharedCursor = null;
const status = message => { $('status').textContent = message; };
function secureUrl(url) {
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
}
// Never send account passwords over plain HTTP outside this device.
const safeOrigin = secureUrl(new URL(location.href));
if (!safeOrigin) { $('login-button').disabled = true; $('register-button').disabled = true; status('Для входа требуется защищённое HTTPS-соединение.'); }


// A 429 is returned before the API handler runs, so retrying this response is
// safe for writes. Respect the bounded server-provided delay for large albums.
async function fetchWithRateRetry(path, options) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(apiUrl(path), { ...options, redirect: 'error' });
    if (response.status !== 429 || attempt >= 3) return response;
    const seconds = Number(response.headers?.get('retry-after'));
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 65) return response;
    status(`Сервер ограничил частоту запросов. Продолжим через ${Math.ceil(seconds)} сек…`);
    await new Promise(resolve => setTimeout(resolve, Math.ceil(seconds) * 1000 + 100));
  }
}

async function request(path, { method = 'GET', body, authenticated = true, headers = {} } = {}) {
  const response = await fetchWithRateRetry(path, {
    method, cache: 'no-store', credentials: 'omit',
    headers: { ...(authenticated && accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const error = new Error(response.status === 401 ? 'Войдите снова: сессия завершилась.' : response.status === 404 ? 'Альбом недоступен: проверьте приглашение или попробуйте позже.' : response.status === 429 ? 'Слишком много запросов. Подождите и повторите.' : response.status === 507 ? 'Лимит загрузок сервера заполнен. Обратитесь к администратору.' : 'Не удалось выполнить запрос. Попробуйте позже.');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function clearAlbum() {
  ++selection;
  activeAlbum = null;
  currentTrackId = null;
  const audio = $('audio');
  audio.pause(); audio.removeAttribute('src'); audio.load();
  $('album-content').hidden = true;
  $('tracks').replaceChildren(); updateTrackControls();
  if (coverObjectUrl) { URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = null; }
  $('album-cover').removeAttribute('src'); $('album-cover').hidden = true;
  $('album-title').textContent = '';
  $('album-artist').textContent = '';
  $('now-playing').textContent = 'Выберите трек';
}

function signOut() {
  if (uploading) { status('Дождитесь завершения текущей операции загрузки.'); return; }
  accessToken = null;
  currentUser = null; uploadState = null;
  $('upload-form').reset(); $('private-recipient').hidden = true;
  for (const field of $('upload-form').elements) field.disabled = false;
  $('share-result').hidden = true; $('upload-button').hidden = false; $('new-upload').hidden = true; $('upload-progress').replaceChildren();
  $('draft-access-form').reset(); $('draft-access-form').elements.albumId.replaceChildren(new Option('Обновите список', ''));
  $('draft-share-result').hidden = true; $('draft-share-link').value = ''; $('more-drafts').hidden = true; draftCursor = null;
  clearListCovers(); $('shared-albums').replaceChildren(); $('album-search').value = ''; $('search-empty').hidden = true; $('more-shared').hidden = true; $('shared-empty').textContent = ''; sharedCursor = null;
  clearAlbum();
  $('account-id').textContent = '';
  $('welcome').textContent = '';
  $('album-panel').hidden = true;
  $('login-panel').hidden = false;
  $('login-form').reset();
}

async function play(track) {
  const currentSelection = ++selection;
  currentTrackId = null;
  const previousAudio = $('audio');
  previousAudio.pause(); previousAudio.removeAttribute('src'); previousAudio.load();
  $('now-playing').textContent = 'Выберите трек';
  updateTrackControls();
  try {
    status('Подготавливаем трек…');
    const media = await request(`/api/v2/shared-albums/${encodeURIComponent(activeAlbum.id)}/tracks/${encodeURIComponent(track.id)}/media?transport=proxy`);
    if (currentSelection !== selection) return;
    const url = new URL(media.url, backendOrigin);
    if (url.origin !== backendOrigin) throw new Error('Небезопасный адрес аудио.');
    if (!secureUrl(url) || url.username || url.password || (location.protocol === 'https:' && url.protocol !== 'https:')) throw new Error('Небезопасный адрес аудио.');
    const audio = $('audio');
    currentTrackId = track.id;
    updateTrackControls();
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
    updateTrackControls();
    void loadCover(album.id, currentSelection);
    status('');
  } catch (error) {
    if (currentSelection !== selection) return;
    status(error.message || 'Не удалось открыть альбом.');
    if (error.status === 401) signOut();
  }
}

async function loadCover(albumId, currentSelection) {
  try {
    const response = await fetch(apiUrl(`/api/v2/shared-albums/${encodeURIComponent(albumId)}/cover`), { headers: { authorization: `Bearer ${accessToken}` }, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!response.ok || !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') || '')) return;
    const blob = await response.blob();
    if (currentSelection !== selection) return;
    coverObjectUrl = URL.createObjectURL(blob);
    $('album-cover').src = coverObjectUrl; $('album-cover').hidden = false;
  } catch { /* Keep the clearly labelled placeholder if cover fetch fails. */ }
}

$('register-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!safeOrigin) { status('Для регистрации требуется защищённое HTTPS-соединение.'); return; }
  const form = event.currentTarget;
  const email = form.elements.email.value;
  $('register-button').disabled = true;
  let created = false;
  try {
    status('Создаём аккаунт…');
    const invitationCode = form.elements.invitationCode.value.trim();
    const session = await request(invitationCode ? '/api/v2/auth/register-invited' : '/api/v2/auth/register', { method: 'POST', body: { email, password: form.elements.password.value, displayName: form.elements.displayName.value, ...(invitationCode ? { invitationCode } : {}) }, authenticated: false });
    created = true;
    // Registration issues a refresh token. Revoke it; do not retain a session.
    await request('/api/v2/auth/logout', { method: 'POST', body: { refreshToken: session.refreshToken }, authenticated: false });
    form.reset();
    $('login-form').elements.email.value = email;
    form.closest('details').open = false;
    status('Аккаунт создан. Теперь войдите со своим паролем.');
  } catch (error) {
    status(created ? 'Аккаунт создан, но не удалось завершить сессию регистрации. Попробуйте войти позже.' : error.status === 403 ? 'Регистрация закрыта или код приглашения недействителен.' : error.status === 409 ? 'Аккаунт с такой почтой уже существует.' : error.status === 429 ? 'Слишком много запросов. Подождите и повторите.' : 'Не удалось создать аккаунт. Проверьте данные и доступность сервера.');
  } finally { form.elements.password.value = ''; form.elements.invitationCode.value = ''; $('register-button').disabled = false; }
});

async function loadSharedAlbums(append = false) {
  if (!accessToken) return;
  const sessionToken = accessToken;
  try {
    const query = append && sharedCursor ? `?limit=50&after=${encodeURIComponent(sharedCursor)}` : '?limit=50';
    const data = await request(`/api/v2/shared-albums${query}`);
    if (sessionToken !== accessToken) return;
    const list = $('shared-albums');
    if (!append) { clearListCovers(); list.replaceChildren(); }
    for (const album of data.items) {
      if (!UUID.test(album.id)) continue;
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button'; button.className = 'track';
      const art = document.createElement('span'); art.className = 'tile-art';
      const fallback = document.createElement('span'); fallback.className = 'tile-fallback'; fallback.textContent = '♫'; fallback.setAttribute('aria-hidden', 'true');
      const playIcon = document.createElement('span'); playIcon.className = 'tile-play'; playIcon.textContent = '▶'; playIcon.setAttribute('aria-hidden', 'true');
      art.append(fallback, playIcon);
      const title = document.createElement('span'); title.className = 'tile-title'; title.textContent = album.title;
      const artist = document.createElement('span'); artist.className = 'tile-artist'; artist.textContent = album.artistDisplay;
      button.setAttribute('aria-label', `Открыть альбом ${album.title} — ${album.artistDisplay}`);
      button.append(art, title, artist);
      button.addEventListener('click', () => { $('album-id').value = album.id; void openAlbum(album.id).then(() => { if (activeAlbum?.id === album.id) $('album-content').scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }); });
      li.append(button); list.append(li);
      void loadListCover(album.id, button, sessionToken, listGeneration);
    }
    sharedCursor = data.nextCursor || null; $('more-shared').hidden = !sharedCursor;
    filterAlbums();
    $('shared-empty').textContent = list.children.length ? '' : 'Пока нет доступных альбомов. Обновите список позже.';
  } catch { if (sessionToken === accessToken) $('shared-empty').textContent = 'Не удалось обновить список. Попробуйте ещё раз.'; }
}
// Covers require the same account-scoped grant as the album; object URLs are
// short-lived and discarded on refresh/sign-out, never stored in browser storage.
async function loadListCover(albumId, button, sessionToken, generation) {
  try {
    const response = await fetch(apiUrl(`/api/v2/shared-albums/${encodeURIComponent(albumId)}/cover`), { headers: { authorization: `Bearer ${sessionToken}` }, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!response.ok || !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') || '')) return;
    const blob = await response.blob();
    if (sessionToken !== accessToken || generation !== listGeneration || !button.isConnected) return;
    const url = URL.createObjectURL(blob); listCoverUrls.add(url);
    const image = document.createElement('img'); image.src = url; image.alt = ''; image.className = 'tile-cover';
    button.querySelector('.tile-art').prepend(image);
  } catch { /* A placeholder remains if a cover is unavailable. */ }
}

// Search is limited to already loaded grants; never imply an online catalogue search.
function filterAlbums() {
  const query = $('album-search').value.trim().toLocaleLowerCase();
  let shown = 0;
  for (const item of $('shared-albums').children) {
    item.hidden = !!query && !item.textContent.toLocaleLowerCase().includes(query);
    if (!item.hidden) shown++;
  }
  $('search-empty').hidden = !query || shown > 0;
}
$('album-search').addEventListener('input', filterAlbums);
$('refresh-shared').addEventListener('click', () => void loadSharedAlbums());
$('more-shared').addEventListener('click', () => void loadSharedAlbums(true));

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
    currentUser = session.user;
    $('welcome').textContent = `Привет, ${session.user.displayName}! Сессия действует до 15 минут.`;
    $('account-id').textContent = session.user.id;
    $('login-panel').hidden = true;
    $('album-panel').hidden = false;
    status('');
    const id = new URL(location.href).searchParams.get('album');
    if (id) { $('album-id').value = id; await openAlbum(id); }
    void loadSharedAlbums();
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
// Every skip obtains a new server-authorized ticket, just like clicking a row.
function updateTrackControls() {
  const tracks = activeAlbum?.tracks || [];
  const index = tracks.findIndex(track => track.id === currentTrackId);
  $('previous-track').disabled = index <= 0;
  $('next-track').disabled = index < 0 || index >= tracks.length - 1;
  $('play-album').disabled = !tracks.length;
  for (const [i, button] of Array.from($('tracks').querySelectorAll('button')).entries()) {
    if (i === index) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}
$('play-album').addEventListener('click', () => { if (activeAlbum?.tracks.length) void play(activeAlbum.tracks[0]); });
function skipTrack(offset) {
  if (!activeAlbum || !currentTrackId) return;
  const index = activeAlbum.tracks.findIndex(track => track.id === currentTrackId);
  const next = index < 0 ? null : activeAlbum.tracks[index + offset];
  if (next) void play(next);
}
$('previous-track').addEventListener('click', () => skipTrack(-1));
$('next-track').addEventListener('click', () => skipTrack(1));
$('audio').addEventListener('error', () => { if (activeAlbum) status('Аудио недоступно. Выберите трек ещё раз, чтобы обновить ссылку.'); });
// Obtain a fresh, account-scoped ticket for each track; never reuse a media
// URL or prefetch the next track. Revocation is checked again by the server.
$('audio').addEventListener('ended', () => {
  if (!activeAlbum || !currentTrackId) return;
  const index = activeAlbum.tracks.findIndex(track => track.id === currentTrackId);
  const next = index < 0 ? null : activeAlbum.tracks[index + 1];
  if (next) void play(next);
  else status('Альбом закончился.');
});


const AUDIO_EXTENSIONS = Object.freeze({ mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/opus', webm: 'audio/webm' });
function describeFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  const contentType = AUDIO_EXTENSIONS[extension];
  if (!contentType || file.size < 1 || file.size > 200 * 1024 * 1024) throw new Error('Поддерживаются непустые MP3, M4A, AAC, FLAC, WAV, OGG, Opus и WebM до 200 МиБ на файл.');
  const title = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 300);
  if (!title) throw new Error('У каждого файла должно быть название.');
  return { file, title, contentType, key: crypto.randomUUID(), uploaded: false, complete: false, uploadId: null, trackId: null };
}
function updateProgress(state) {
  const list = $('upload-progress'); list.replaceChildren();
  for (const item of state.items) {
    const li = document.createElement('li');
    li.textContent = `${item.title} — ${item.complete ? 'загружен, ожидает обработки' : item.uploaded ? 'проверяется' : 'ожидает загрузки'}`;
    list.append(li);
  }
}
function freezeUploadForm(disabled) {
  for (const field of $('upload-form').elements) if (field.id !== 'upload-button') field.disabled = disabled;
}
$('upload-form').elements.privateAlbum.addEventListener('change', event => {
  $('private-recipient').hidden = !event.currentTarget.checked;
});
$('upload-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (uploading || !accessToken || !currentUser) return;
  try {
    if (!uploadState) {
      const form = event.currentTarget;
      const title = form.elements.title.value.trim();
      const artist = form.elements.artist.value.trim();
      const privateAlbum = form.elements.privateAlbum.checked;
      const recipient = privateAlbum ? form.elements.recipient.value.trim() : '';
      const files = Array.from(form.elements.files.files);
      const cover = form.elements.cover.files[0];
      const coverType = cover?.type || ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[cover?.name.split('.').pop().toLowerCase()];
      if (!title || title.length > 300 || !artist || artist.length > 120 || (recipient && !EMAIL.test(recipient)) || !form.elements.rights.checked || files.length < 1 || files.length > 100) throw new Error('Укажите название и исполнителя, проверьте почту, подтвердите права и выберите от 1 до 100 файлов.');
      if (!cover || cover.size < 1 || cover.size > 8 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(coverType)) throw new Error('Выберите обложку PNG, JPEG или WebP до 8 МиБ.');
      uploadState = { title, artist, recipient, privateAlbum, audienceComplete: false, cover, coverType, coverComplete: false, items: files.map(describeFile), draft: null, draftAttempted: false };
      freezeUploadForm(true); updateProgress(uploadState);
    }
    const state = uploadState;
    if (state.draftAttempted && !state.draft) throw new Error('Результат создания черновика неизвестен. Не повторяйте загрузку: сначала проверьте список черновиков владельца.');
    uploading = true; $('upload-button').disabled = true; $('logout').disabled = true;
    if (currentUser.role === 'listener') {
      status('Создаём профиль исполнителя…');
      await request('/api/v2/me/artist', { method: 'POST', body: { stageName: state.artist, rightsConfirmed: true, offerVersion: 'private-alpha-v1' } });
      currentUser.role = 'artist';
    }
    for (const item of state.items) {
      if (item.complete) continue;
      if (!item.uploaded) {
        status(`Загружаем: ${item.title}`);
        const intent = await request('/api/v2/uploads', { method: 'POST', headers: { 'Idempotency-Key': item.key }, body: { title: item.title, artistDisplay: state.artist, contentType: item.contentType, sizeBytes: item.file.size } });
        item.uploadId = intent.uploadId; item.trackId = intent.trackId;
        const uploaded = await fetchWithRateRetry(`/api/v2/uploads/${encodeURIComponent(item.uploadId)}/content`, { method: 'PUT', headers: { 'Content-Type': item.contentType, authorization: `Bearer ${accessToken}` }, body: item.file, credentials: 'omit', cache: 'no-store', redirect: 'error' });
        if (!uploaded.ok) throw new Error('Не удалось передать файл. Повторите попытку.');
        item.uploaded = true; updateProgress(state);
      }
      status(`Проверяем: ${item.title}`);
      await request(`/api/v2/uploads/${encodeURIComponent(item.uploadId)}/complete`, { method: 'POST' });
      item.complete = true; updateProgress(state);
    }
    if (!state.draft) {
      status('Создаём черновик альбома…');
      state.draftAttempted = true;
      state.draft = await request('/api/v2/album-drafts', { method: 'POST', body: { title: state.title, artistDisplay: state.artist, trackIds: state.items.map(item => item.trackId) } });
    }
    if (!state.coverComplete) {
      status('Сохраняем обложку…');
      const coverResponse = await fetch(apiUrl(`/api/v2/album-drafts/${encodeURIComponent(state.draft.id)}/cover`), { method: 'PUT', headers: { authorization: `Bearer ${accessToken}`, 'content-type': state.coverType }, body: state.cover, credentials: 'omit', cache: 'no-store', redirect: 'error' });
      if (!coverResponse.ok) throw new Error(coverResponse.status === 507 ? 'Лимит загрузок сервера заполнен. Обратитесь к администратору.' : coverResponse.status === 413 ? 'Обложка превышает доступную квоту или размер.' : coverResponse.status === 503 ? 'Сервер занят обработкой обложек. Повторите попытку.' : 'Не удалось сохранить обложку. Проверьте файл и повторите.');
      state.coverComplete = true;
    }
    if (!state.privateAlbum && !state.audienceComplete) {
      status('Открываем альбом зарегистрированным слушателям…');
      await request(`/api/v2/album-drafts/${encodeURIComponent(state.draft.id)}/audience`, { method: 'POST', body: { audience: 'registered', rightsConfirmed: true } });
      state.audienceComplete = true;
    }
    if (state.recipient) {
      status('Предоставляем доступ…');
      await request(`/api/v2/album-drafts/${encodeURIComponent(state.draft.id)}/access`, { method: 'POST', body: { recipientEmail: state.recipient, rightsConfirmed: true, durationDays: 30 } });
      const link = new URL(location.pathname, location.origin); link.searchParams.set('album', state.draft.id);
      $('share-link').value = link.href;
      $('share-result').hidden = false;
    }
    $('upload-button').hidden = true; $('new-upload').hidden = false;
    status(!state.privateAlbum ? 'Альбом открыт для зарегистрированных пользователей и появится после обработки всех треков.' : state.recipient ? 'Приватный альбом станет доступен указанному слушателю после обработки всех треков.' : 'Приватный альбом загружен. Доступ слушателю можно предоставить позже в «Мои загруженные альбомы».');
  } catch (error) {
    status(error.status === 401 ? 'Сессия истекла. Загрузка остановлена; для продолжения потребуется снова войти.' : (error.message || 'Загрузка остановлена. Попробуйте снова.'));
  } finally { uploading = false; $('upload-button').disabled = false; $('logout').disabled = false; }
});
$('new-upload').addEventListener('click', () => {
  if (uploading || !uploadState?.draft || !$('upload-button').hidden) return;
  uploadState = null;
  $('upload-form').reset(); $('private-recipient').hidden = true; freezeUploadForm(false);
  $('upload-progress').replaceChildren(); $('share-result').hidden = true;
  $('share-link').value = ''; $('upload-button').hidden = false; $('new-upload').hidden = true;
  status('Можно загрузить следующий альбом.');
});
$('copy-link').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('share-link').value); status('Ссылка скопирована.'); }
  catch { status('Не удалось скопировать автоматически. Скопируйте ссылку вручную.'); }
});
async function loadDrafts(append = false) {
  if (!accessToken) return;
  const sessionToken = accessToken;
  try {
    status('Обновляем список альбомов…');
    const query = append && draftCursor ? `?limit=50&after=${encodeURIComponent(draftCursor)}` : '?limit=50';
    const data = await request(`/api/v2/album-drafts${query}`);
    if (accessToken !== sessionToken) return;
    const select = $('draft-access-form').elements.albumId;
    if (!append) select.replaceChildren(new Option('Выберите альбом', ''));
    for (const album of data.items) {
      if (!UUID.test(album.id)) continue;
      const option = document.createElement('option'); option.value = album.id; option.textContent = `${album.title} — ${album.artistDisplay} · ${album.audience === 'registered' ? 'всем' : 'приватный'}`; select.append(option);
    }
    draftCursor = data.nextCursor || null; $('more-drafts').hidden = !draftCursor;
    $('draft-share-result').hidden = true;
    status(data.items.length ? 'Список альбомов обновлён.' : 'Альбомы не найдены.');
  } catch (error) { status(error.message || 'Не удалось получить список альбомов.'); }
}
$('refresh-drafts').addEventListener('click', () => void loadDrafts());
$('more-drafts').addEventListener('click', () => void loadDrafts(true));
$('draft-access-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const albumId = form.elements.albumId.value, recipient = form.elements.recipient.value.trim();
  const sessionToken = accessToken;
  if (!UUID.test(albumId) || !EMAIL.test(recipient) || !form.elements.rights.checked) { status('Выберите альбом, укажите почту слушателя и подтвердите права.'); return; }
  try {
    await request(`/api/v2/album-drafts/${encodeURIComponent(albumId)}/access`, { method: 'POST', body: { recipientEmail: recipient, rightsConfirmed: true, durationDays: 30 } });
    if (accessToken !== sessionToken) return;
    const link = new URL(location.pathname, location.origin); link.searchParams.set('album', albumId);
    $('draft-share-link').value = link.href; $('draft-share-result').hidden = false;
    status('Доступ предоставлен на 30 дней. Альбом откроется после обработки всех треков.');
  } catch (error) { status(error.message || 'Не удалось предоставить доступ.'); }
});
async function changeAlbumAudience(audience) {
  const form = $('draft-access-form');
  const albumId = form.elements.albumId.value;
  if (!UUID.test(albumId)) { status('Выберите альбом.'); return; }
  if (audience === 'registered' && !form.elements.publishRights.checked) { status('Подтвердите право открыть альбом всем зарегистрированным пользователям.'); return; }
  try {
    await request(`/api/v2/album-drafts/${encodeURIComponent(albumId)}/audience`, { method: 'POST', body: { audience, ...(audience === 'registered' ? { rightsConfirmed: true } : {}) } });
    status(audience === 'registered' ? 'Альбом открыт для зарегистрированных пользователей после обработки.' : 'Альбом приватный. Ранее выданные доступы остаются активными до отзыва или окончания срока.');
  } catch (error) { status(error.message || 'Не удалось изменить аудиторию.'); }
}
$('make-public').addEventListener('click', () => void changeAlbumAudience('registered'));
$('make-private').addEventListener('click', () => void changeAlbumAudience('private'));
$('revoke-draft').addEventListener('click', async () => {
  const form = $('draft-access-form');
  const albumId = form.elements.albumId.value, recipient = form.elements.recipient.value.trim();
  const sessionToken = accessToken;
  if (!UUID.test(albumId) || !EMAIL.test(recipient)) { status('Выберите альбом и укажите почту слушателя.'); return; }
  try {
    await request(`/api/v2/album-drafts/${encodeURIComponent(albumId)}/access`, { method: 'DELETE', body: { recipientEmail: recipient } });
    if (accessToken !== sessionToken) return;
    $('draft-share-result').hidden = true; $('draft-share-link').value = '';
    status('Доступ отозван. Уже полученные данные отозвать нельзя.');
  } catch (error) { status(error.message || 'Не удалось отозвать доступ.'); }
});
$('copy-draft-link').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('draft-share-link').value); status('Ссылка скопирована.'); }
  catch { status('Не удалось скопировать автоматически. Скопируйте ссылку вручную.'); }
});

$('revoke-link').addEventListener('click', async () => {
  if (!uploadState?.draft || uploading) return;
  try {
    await request(`/api/v2/album-drafts/${encodeURIComponent(uploadState.draft.id)}/access`, { method: 'DELETE', body: { recipientEmail: uploadState.recipient } });
    $('share-result').hidden = true;
    status('Доступ отозван. Уже полученные данные отозвать нельзя.');
  } catch (error) { status(error.message || 'Не удалось отозвать доступ.'); }
});

for (const link of document.querySelectorAll('#nav-upload, .top-action')) link.addEventListener('click', event => { if (accessToken) $('upload-panel').open = true; else { event.preventDefault(); $('login-panel').scrollIntoView?.({ behavior: 'smooth', block: 'start' }); } });
