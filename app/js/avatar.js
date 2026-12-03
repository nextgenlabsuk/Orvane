/* ==========================================================================
   DAYMATE — profile photo
   • Stored in the PRIVATE Supabase bucket `avatars`, one fixed object per person: `<user id>/avatar.jpg`.
     Storage policies only let a signed-in person read/write/delete inside their own folder.
   • The photo is shown through a short-lived signed URL (1 hour), refreshed when it nears expiry.
     Nothing is public and there is no photo URL stored in the database.
   • Photos are centre-cropped to a square, resized to 512px and re-encoded as JPEG (≈50–120 KB)
     in the browser before upload. Any EXIF/GPS data is dropped by the re-encode.
   ========================================================================== */
import { session } from './session.js';

export const AVATAR_BUCKET = 'avatars';
export const AVATAR_SIZE = 512;
const MAX_INPUT = 20 * 1024 * 1024;       // refuse absurdly large originals before decoding
const URL_TTL = 3600;                     // seconds
const REFRESH_AFTER = 40 * 60 * 1000;     // ms

/** Inner HTML for any avatar circle: the photo when there is one, otherwise initial or default icon. */
export function avatarInner(DM, name) {
  const { esc, icon } = DM.helpers;
  const url = DM.Account.user ? DM.Account.avatarUrl : '';
  if (url) return `<img class="avatar__img" data-avatar-img src="${esc(url)}" alt="" decoding="async">`;
  const initial = (name || '').trim().charAt(0).toUpperCase();
  return initial ? esc(initial) : icon('user');
}

export function initAvatar(DM) {
  const { Account, UI } = DM;
  let loadedFor = '', loading = false, loadedAt = 0, busy = false;
  const path = () => `${Account.user.id}/avatar.jpg`;
  const storage = () => session.client.storage.from(AVATAR_BUCKET);

  async function signed() {
    const { data, error } = await storage().createSignedUrl(path(), URL_TTL);
    if (error || !data || !data.signedUrl) return '';
    return data.signedUrl;
  }

  /** Fetch (or refresh) the signed URL. A missing object simply means "no photo yet". */
  async function load(force = false) {
    if (loading || !Account.user || !session.client) return;
    const uid = Account.user.id;
    if (!force && loadedFor === uid && Date.now() - loadedAt < REFRESH_AFTER) return;
    loading = true;
    try {
      const url = await signed();
      if (Account.user && Account.user.id === uid) { loadedFor = uid; loadedAt = Date.now(); if (url !== Account.avatarUrl) Account.set({ avatarUrl: url }); }
    } catch (_) { /* offline: keep whatever is showing */ }
    finally { loading = false; }
  }

  /* ---- image processing ---- */
  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* fall through */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  async function compress(file) {
    const img = await decode(file);
    const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
    if (!w || !h) throw new Error('decode');
    const side = Math.min(w, h), size = Math.min(AVATAR_SIZE, side);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);          // flatten transparency for JPEG
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    if (img.close) img.close();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!blob || blob.type !== 'image/jpeg') throw new Error('encode');
    return blob;
  }

  async function upload(file) {
    if (busy) return;
    if (!Account.user || !session.client) { UI.toast('Sign in to add a profile photo.'); return; }
    if (!file || !/^image\//.test(file.type || '')) { UI.toast('Please choose an image (JPEG, PNG or WebP).'); return; }
    if (file.size > MAX_INPUT) { UI.toast('That photo is too large. Try a smaller one.'); return; }
    busy = true; document.body.classList.add('is-avatar-busy');
    try {
      const blob = await compress(file);
      const { error } = await storage().upload(path(), blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' });
      if (error) throw error;
      const url = await signed();
      loadedFor = Account.user.id; loadedAt = Date.now();
      Account.set({ avatarUrl: url });
      UI.toast('Profile photo updated.');
    } catch (err) {
      console.warn('[DAYMATE] Photo upload failed:', err);
      UI.toast(err && (err.message === 'decode' || err.message === 'encode') ? 'We couldn’t read that image. Try a different photo.' : 'Couldn’t upload your photo. Check your connection and try again.');
    } finally { busy = false; document.body.classList.remove('is-avatar-busy'); }
  }

  async function remove() {
    if (busy || !Account.user || !session.client) return;
    busy = true;
    try {
      const { error } = await storage().remove([path()]);
      if (error) throw error;
      loadedFor = Account.user.id; loadedAt = Date.now();
      Account.set({ avatarUrl: '' });
      UI.toast('Profile photo removed.');
    } catch (err) {
      console.warn('[DAYMATE] Photo removal failed:', err);
      UI.toast('Couldn’t remove your photo. Please try again.');
    } finally { busy = false; }
  }

  /* ---- file picker (no `capture`, so phones offer camera or library) ---- */
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp,image/heic,image/*'; input.hidden = true; input.id = 'avatarFile';
  input.setAttribute('aria-label', 'Choose a profile photo');
  document.body.appendChild(input);
  input.addEventListener('change', () => { const f = input.files && input.files[0]; input.value = ''; if (f) upload(f); });

  DM.registerActions({
    'avatar-pick': () => { if (!Account.user) { UI.toast('Sign in to add a profile photo.'); return; } input.click(); },
    'avatar-remove': () => remove(),
  });

  /* ---- header avatar (lives in index.html) ---- */
  function paintHeader() {
    const btn = document.getElementById('avatarBtn');
    if (!btn) return;
    let img = btn.querySelector('.avatar__img');
    const url = Account.user ? Account.avatarUrl : '';
    if (url) {
      if (!img) { img = document.createElement('img'); img.className = 'avatar__img'; img.alt = ''; img.setAttribute('data-avatar-img', ''); btn.prepend(img); }
      if (img.getAttribute('src') !== url) img.src = url;
      btn.classList.add('has-photo');
    } else { if (img) img.remove(); btn.classList.remove('has-photo'); }
  }
  DM.onRender(() => {
    paintHeader();
    if (Account.user && session.client && (loadedFor !== Account.user.id || Date.now() - loadedAt > REFRESH_AFTER)) load();
  });
  // An expired signed URL fails to load: fetch a fresh one once.
  document.addEventListener('error', (e) => { if (e.target && e.target.matches && e.target.matches('img[data-avatar-img]')) load(true); }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

  return { load, upload, remove };
}
