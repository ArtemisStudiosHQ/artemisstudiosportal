// Never run inside another site's frame (clickjacking). GitHub Pages can't send the header that blocks
// framing, so the page hides itself and tries to open on its own instead.
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location = window.location.href; } catch { /* the framing site blocked it; the page stays hidden */ }
  throw new Error('The studio portal cannot be shown inside another site.');
}

import { PLATFORMS, STORES, formatBytes } from './catalog.js?v=20261215a';
import { SOCIALS, SOCIAL_BY_KEY, iconSvg, socialUrl, emailOk, phoneHref } from './social-icons.js?v=20261215a';

const $ = selector => document.querySelector(selector);
const setupNotice = $('#setup-notice'), loginPanel = $('#login-panel'), managerPanel = $('#manager-panel'), mfaPanel = $('#mfa-panel');
let client, currentUser;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say = (node, message, kind = '') => { node.textContent = message; node.className = `form-message ${kind}`; };
const slugify = value => value.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
const lines = value => String(value || '').split('\n').map(v => v.trim()).filter(Boolean);
const MAX_UPLOAD = 50 * 1024 * 1024;
const NEEDS_UPDATE = 'The database needs a one-time update for guides and questions. In Supabase, open SQL Editor, paste everything from supabase-guides-update.sql and press Run. Then save again.';
const STORE_KEYS = Object.keys(STORES);
// Collections: the original three are saved as short keys (the website already knows them); any other
// collection you type is saved as you typed it. The website makes a filter button for each one in use.
const COLLECTIONS = { business: 'Business tools', mobile: 'Mobile apps', games: 'Games', web: 'Web & digital', experiments: 'Experiments' };
const collectionName = c => COLLECTIONS[c] || String(c || '').trim();
const collectionValue = text => {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  const known = Object.entries(COLLECTIONS).find(([, name]) => name.toLowerCase() === t.toLowerCase());
  return known ? known[0] : t;
};
let usedCollections = [];
function renderCollections() {
  const names = [...new Set([...Object.values(COLLECTIONS), ...usedCollections.map(collectionName)].filter(Boolean))];
  $('#collection-options').innerHTML = names.map(n => `<option value="${esc(n)}"></option>`).join('');
}

// What's being edited: screenshots and downloads live here until "Save project".
let shots = [];       // { url, path } saved, or { file, preview } new
let downloads = [];   // { platform, label, url, path, file_name, size, mode, file }
let removedPaths = [];
let guides = [];      // { slug, title, summary, kind, published, open, steps: [{ title, text, image_url, image_path, file, preview }] }
let faqs = [];        // { question, answer, topic }
let demo = { mode: 'file', url: '', path: '', file: null };  // the silent clip on the project page
let extraButtons = []; // { label, url } buttons under the download button on the project page
let tutorials = [];   // { title, url } video links (YouTube plays on the page)

async function start() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = await import('./supabase-config.js');
  mediaGateway = String((await import('./portal-config.js?v=20261211r').catch(() => ({}))).MEDIA_GATEWAY_URL || '').replace(/\/+$/, '');
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) { setupNotice.hidden = false; return; }
  const { createClient } = await import('./vendor/supabase-js-2.45.4.mjs');
  client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  $('#login-form').addEventListener('submit', signIn);
  $('#logout-button').addEventListener('click', async () => { await client.auth.signOut(); showLogin(); });
  $('#mfa-form').addEventListener('submit', submitMfaCode);
  $('#mfa-cancel').addEventListener('click', async () => { await client.auth.signOut(); showLogin(); });
  $('#project-form').addEventListener('submit', saveProject);
  $('#cancel-edit').addEventListener('click', () => resetForm());
  $('#refresh-button').addEventListener('click', loadAdminProjects);
  $('#refresh-stats').addEventListener('click', loadStats);
  document.querySelectorAll('#project-form input[name="delivery"]').forEach(r => r.addEventListener('change', showDelivery));
  ['credit_kind', 'credit_page'].forEach(n => $('#project-form').elements[n].addEventListener('change', showCredit));
  $('#refresh-inbox').addEventListener('click', loadInbox);
  setupShots();
  setupDownloads();
  setupGuides();
  setupFaqs();
  setupVideos();
  setupSiteDetails();
  const { data: { session } } = await client.auth.getSession();
  if (session) await requireSecondStep(session.user); else showLogin();
  client.auth.onAuthStateChange((_event, sessionNow) => { if (!sessionNow) showLogin(); });
}

function showLogin(message = '') { currentUser = null; loginPanel.hidden = false; managerPanel.hidden = true; mfaPanel.hidden = true; if (message) say($('#login-message'), message, 'error'); }

// Two-step sign-in. After the password, the session must pass a 6-digit code from an authenticator app
// (Google Authenticator, 1Password, Authy…). The database refuses admin changes without it, so this
// screen is a convenience, not the protection itself.
let mfaFactorId = null, mfaUser = null;
async function requireSecondStep(user) {
  mfaUser = user;
  const { data: level } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level?.currentLevel === 'aal2') { mfaPanel.hidden = true; return verifyAdmin(user); }
  const { data: factors, error } = await client.auth.mfa.listFactors();
  if (error) { showLogin(error.message); return; }
  const verified = (factors?.totp || []).find(f => f.status === 'verified');
  loginPanel.hidden = true; managerPanel.hidden = true; mfaPanel.hidden = false;
  $('#mfa-form').reset(); say($('#mfa-message'), '');
  if (verified) {
    mfaFactorId = verified.id;
    $('#mfa-title').textContent = 'Enter your 6-digit code.';
    $('#mfa-intro').textContent = 'Open your authenticator app and type the code shown for Artemis Studios.';
    $('#mfa-setup').hidden = true;
  } else {
    // First time: remove any half-finished setup, then show a new QR code to scan.
    for (const f of (factors?.all || []).filter(f => f.factor_type === 'totp' && f.status !== 'verified')) await client.auth.mfa.unenroll({ factorId: f.id });
    const { data: enrolled, error: e } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Studio portal ${new Date().toISOString().slice(0, 10)}` });
    if (e) { say($('#mfa-message'), e.message, 'error'); return; }
    mfaFactorId = enrolled.id;
    $('#mfa-title').textContent = 'Set up two-step sign-in.';
    $('#mfa-intro').textContent = 'Scan this code with an authenticator app on your phone, then type the 6-digit code it shows. You will need the app every time you sign in to the portal.';
    $('#mfa-qr').src = enrolled.totp.qr_code;
    $('#mfa-secret').textContent = enrolled.totp.secret;
    $('#mfa-setup').hidden = false;
  }
  $('#mfa-form input').focus();
}
async function submitMfaCode(event) {
  event.preventDefault();
  const code = String(new FormData(event.currentTarget).get('code') || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) { say($('#mfa-message'), 'Enter the 6 digits from your authenticator app.', 'error'); return; }
  say($('#mfa-message'), 'Checking…');
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code });
  if (error) { say($('#mfa-message'), 'That code did not work. Codes change every 30 seconds; try the current one.', 'error'); return; }
  mfaPanel.hidden = true;
  await verifyAdmin(mfaUser);
}

async function verifyAdmin(user) {
  const { data, error } = await client.from('studio_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (error || !data) { await client.auth.signOut(); showLogin('This account is not authorized for the studio portal.'); return; }
  currentUser = user; loginPanel.hidden = true; managerPanel.hidden = false;
  await Promise.all([loadAdminProjects(), loadInbox(), loadSiteDetails()]);
}
async function signIn(event) {
  event.preventDefault(); const form = new FormData(event.currentTarget);
  say($('#login-message'), 'Signing in…');
  const { data, error } = await client.auth.signInWithPassword({ email: form.get('email'), password: form.get('password') });
  if (error) {
    // supabase-js reports an unreachable server as a bare "Failed to fetch"
    const unreachable = error.name === 'AuthRetryableFetchError' || /fetch|network|load failed/i.test(error.message || '');
    say($('#login-message'), unreachable
      ? "Can't reach the studio database. Check your connection. If you're online, the Supabase project may be paused. Restore it from the Supabase dashboard."
      : error.message, 'error');
    return;
  }
  say($('#login-message'), '');
  await requireSecondStep(data.user);
}

// Demo videos go to Cloudflare R2 through the gateway (free downloads); everything else stays in Supabase.
// R2 videos are remembered with a path starting "r2:" so removing them goes to the right place.
let mediaGateway = '';
async function sessionToken() {
  const { data } = await client.auth.getSession();
  return data?.session?.access_token || '';
}
async function uploadVideo(file, projectId) {
  if (!mediaGateway) return uploadFile(file, projectId, 'demo');
  const response = await fetch(`${mediaGateway}/api/media?project=${encodeURIComponent(projectId)}&name=${encodeURIComponent(file.name)}`, {
    method: 'POST', body: file, headers: { 'Content-Type': file.type, Authorization: `Bearer ${await sessionToken()}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || `The video could not be uploaded (${response.status}).`);
  return { url: result.url, path: `r2:${result.key}` };
}
async function removeStored(paths) {
  const r2 = paths.filter(p => p.startsWith('r2:')), supa = paths.filter(p => !p.startsWith('r2:'));
  const errors = [];
  if (supa.length) { const { error } = await client.storage.from('project-files').remove(supa); if (error) errors.push(error.message); }
  if (r2.length && mediaGateway) {
    const token = await sessionToken();
    for (const p of r2) {
      const response = await fetch(`${mediaGateway}/api/media?key=${encodeURIComponent(p.slice(3))}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
      if (!response?.ok) errors.push(`Could not remove a video from Cloudflare (${response?.status || 'offline'}).`);
    }
  }
  return errors;
}

// Pictures are made smaller in the browser before upload, so the website stays quick to load:
// icons up to 512 pixels, screenshots and guide pictures up to 2000. Saved as WebP where the browser can,
// and only when that is actually smaller than the original. SVGs, GIFs and files are left as they are.
const MAX_SIDE = { artwork: 512, screenshot: 2000, guide: 2000 };
async function shrinkImage(file, kind) {
  const max = MAX_SIDE[kind];
  if (!max || !/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.86));
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === 'image/webp' ? 'webp' : 'png';
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type });
  } catch { return file; }
}

async function uploadFile(file, projectId, kind) {
  file = await shrinkImage(file, kind);
  const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-100) || kind;
  const path = `${projectId}/${kind}-${Date.now()}-${safeName}`;
  const { error } = await client.storage.from('project-files').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
  if (error) {
    if (/maximum allowed size|too large|413/i.test(error.message || '')) throw new Error(`${file.name} is too big to upload here. Put it on GitHub Releases and paste the link instead.`);
    throw error;
  }
  const { data } = client.storage.from('project-files').getPublicUrl(path);
  return { path, url: data.publicUrl };
}

// ── Screenshots ──
function setupShots() {
  $('#shots-input').addEventListener('change', event => {
    for (const file of event.target.files) shots.push({ file, preview: URL.createObjectURL(file) });
    event.target.value = '';
    renderShots();
  });
  $('#shots-list').addEventListener('click', event => {
    const button = event.target.closest('[data-shot-action]');
    if (!button) return;
    const i = Number(button.dataset.i), action = button.dataset.shotAction;
    if (action === 'remove') { const [gone] = shots.splice(i, 1); if (gone.path) removedPaths.push(gone.path); if (gone.preview) URL.revokeObjectURL(gone.preview); }
    if (action === 'left' && i > 0) [shots[i - 1], shots[i]] = [shots[i], shots[i - 1]];
    if (action === 'right' && i < shots.length - 1) [shots[i + 1], shots[i]] = [shots[i], shots[i + 1]];
    renderShots();
  });
}
function renderShots() {
  $('#shots-list').innerHTML = shots.length
    ? shots.map((s, i) => `<figure class="shot-thumb${s.file ? ' is-new' : ''}"><img src="${esc(s.preview || s.url)}" alt="Screenshot ${i + 1}"><figcaption><button type="button" data-shot-action="left" data-i="${i}" aria-label="Move earlier"${i === 0 ? ' disabled' : ''}>‹</button><button type="button" data-shot-action="right" data-i="${i}" aria-label="Move later"${i === shots.length - 1 ? ' disabled' : ''}>›</button><button type="button" class="delete" data-shot-action="remove" data-i="${i}">Remove</button></figcaption></figure>`).join('')
    : '<p class="empty-note">No screenshots yet.</p>';
}

// ── Downloads ──
const platformOptions = selected => Object.entries(PLATFORMS).map(([key, p]) => `<option value="${key}"${key === selected ? ' selected' : ''}>${esc(p.label)}${p.short && key !== 'other' ? ` (${esc(p.short)})` : ''}</option>`).join('');
function setupDownloads() {
  $('#add-download').addEventListener('click', () => {
    const used = new Set(downloads.map(d => d.platform));
    const next = ['mac-arm', 'mac-intel', 'windows-x64', 'linux-appimage', 'android-apk'].find(k => !used.has(k)) || 'other';
    downloads.push({ platform: next, label: '', url: '', mode: 'file' });
    renderDownloads();
    $('#downloads-list').lastElementChild?.querySelector('select')?.focus();
  });
  const list = $('#downloads-list');
  list.addEventListener('click', event => {
    const row = event.target.closest('[data-row]'); if (!row) return;
    const d = downloads[Number(row.dataset.row)];
    const mode = event.target.closest('[data-mode]')?.dataset.mode;
    if (mode && mode !== d.mode) { d.mode = mode; renderDownloads(); return; }
    if (event.target.closest('[data-remove]')) {
      if (d.path) removedPaths.push(d.path);
      downloads.splice(Number(row.dataset.row), 1); renderDownloads();
    }
  });
  list.addEventListener('input', event => {
    const row = event.target.closest('[data-row]'); if (!row) return;
    const d = downloads[Number(row.dataset.row)], key = event.target.dataset.k;
    if (key === 'platform' || key === 'label' || key === 'url') d[key] = event.target.value;
  });
  list.addEventListener('change', event => {
    if (event.target.dataset.k !== 'file') return;
    const row = event.target.closest('[data-row]');
    const d = downloads[Number(row.dataset.row)], file = event.target.files[0] || null;
    d.file = file;
    const note = row.querySelector('.file-note');
    if (file && file.size > MAX_UPLOAD) { note.textContent = `${file.name} is ${formatBytes(file.size)}. Uploads can be up to 50 MB, so put this one on GitHub Releases and use “Paste a link”.`; note.className = 'file-note error'; }
    else if (file) { note.textContent = `${file.name}, ${formatBytes(file.size)}. Uploads when you save.`; note.className = 'file-note'; }
  });
}
function renderDownloads() {
  $('#downloads-list').innerHTML = downloads.length ? downloads.map((d, i) => {
    const current = d.path && d.mode === 'file' ? `Current file: ${esc(d.file_name || d.path.split('/').pop())}${d.size ? `, ${formatBytes(d.size)}` : ''}. Choose a new one to replace it.` : '';
    return `<div class="dl-edit" data-row="${i}">
      <div class="form-two"><label>System<select data-k="platform">${platformOptions(d.platform)}</select></label><label>Button label <small>Optional</small><input data-k="label" value="${esc(d.label || '')}" placeholder="Uses the system name"></label></div>
      <div class="seg" role="group" aria-label="Where the file is"><button type="button" data-mode="file" aria-pressed="${d.mode === 'file'}">Upload a file</button><button type="button" data-mode="link" aria-pressed="${d.mode === 'link'}">Paste a link</button></div>
      ${d.mode === 'file'
        ? `<label>Installer file<input data-k="file" type="file"></label><p class="file-note">${current}</p>`
        : `<label>Download link<input data-k="url" type="url" value="${esc(d.path ? '' : d.url || '')}" placeholder="https://github.com/you/app/releases/download/v1.0.0/app.dmg"></label>`}
      <button type="button" class="dl-remove" data-remove>Remove this download</button>
    </div>`;
  }).join('') : '<p class="empty-note">No downloads yet. Add one for each system the project runs on.</p>';
}

// ── Guides ──
const GUIDE_KINDS = { install: 'Installation', setup: 'Setup', howto: 'How-to' };
const newStep = () => ({ title: '', text: '', links: [], image_url: '', image_path: '' });
// Links on a guide or a step: any web links (YouTube, TikTok, Instagram, anything). Older saves had one video_url.
const linksFrom = x => [...(Array.isArray(x?.video_urls) ? x.video_urls : []), ...(x?.video_url ? [x.video_url] : [])].filter((u, i, all) => u && all.indexOf(u) === i);
const cleanLinks = links => [...new Set(links.map(videoLink).filter(Boolean))];
const linksEdit = (links, act) => `<div class="links-edit">${links.map((u, li) => `<div class="link-row" data-li="${li}"><input data-link type="url" value="${esc(u)}" placeholder="https://… (YouTube, TikTok, Instagram or any link)"><button type="button" class="delete" data-${act}="remove-link" aria-label="Remove link ${li + 1}">✕</button></div>`).join('')}<button type="button" class="portal-secondary link-add" data-${act}="add-link">${links.length ? 'Add another link' : 'Add a link'}</button></div>`;
const moveItem = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; };
const dropStepImage = st => { if (st.image_path) removedPaths.push(st.image_path); if (st.preview) URL.revokeObjectURL(st.preview); Object.assign(st, { image_url: '', image_path: '', file: null, preview: '' }); };

function setupGuides() {
  $('#add-guide').addEventListener('click', () => {
    guides.forEach(g => { g.open = false; });
    guides.push({ slug: '', title: '', summary: '', links: [], kind: 'install', published: true, open: true, steps: [newStep()] });
    renderGuides();
    $('#guides-list').lastElementChild?.querySelector('[data-gk="title"]')?.focus();
  });
  const list = $('#guides-list');
  // Typing updates the guide in place (no redraw, so the cursor stays where it is).
  list.addEventListener('input', event => {
    const box = event.target.closest('[data-g]'); if (!box) return;
    const g = guides[Number(box.dataset.g)], gk = event.target.dataset.gk, sk = event.target.dataset.sk;
    if (gk && gk !== 'published') { g[gk] = event.target.value; if (gk === 'title') box.querySelector('.guide-edit-name').textContent = g.title.trim() || 'Untitled guide'; }
    if (sk && sk !== 'file') g.steps[Number(event.target.closest('[data-s]').dataset.s)][sk] = event.target.value;
    if (event.target.hasAttribute('data-link')) {
      const li = Number(event.target.closest('[data-li]').dataset.li), stepBox = event.target.closest('[data-s]');
      (stepBox ? g.steps[Number(stepBox.dataset.s)].links : g.links)[li] = event.target.value;
    }
  });
  list.addEventListener('change', event => {
    const box = event.target.closest('[data-g]'); if (!box) return;
    const g = guides[Number(box.dataset.g)];
    if (event.target.dataset.gk === 'published') { g.published = event.target.checked; renderGuides(); return; }
    if (event.target.dataset.sk === 'file') {
      const st = g.steps[Number(event.target.closest('[data-s]').dataset.s)], file = event.target.files[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) { alert('Choose a picture (PNG, JPG or WebP).'); event.target.value = ''; return; }
      if (file.size > 10 * 1024 * 1024) { alert(`${file.name} is ${formatBytes(file.size)}. Pictures can be up to 10 MB.`); event.target.value = ''; return; }
      dropStepImage(st);
      st.file = file; st.preview = URL.createObjectURL(file);
      renderGuides();
    }
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-ga], [data-sa]'); if (!button) return;
    const gi = Number(button.closest('[data-g]').dataset.g), g = guides[gi];
    const ga = button.dataset.ga, sa = button.dataset.sa;
    if (ga === 'toggle') g.open = !g.open;
    if (ga === 'up') moveItem(guides, gi, -1);
    if (ga === 'down') moveItem(guides, gi, 1);
    if (ga === 'remove') {
      if (!confirm(`Remove the guide “${g.title || 'Untitled guide'}”? Its page stops working when you save.`)) return;
      g.steps.forEach(dropStepImage); guides.splice(gi, 1);
    }
    if (ga === 'add-step') g.steps.push(newStep());
    if (ga === 'add-link') g.links.push('');
    if (ga === 'remove-link') g.links.splice(Number(button.closest('[data-li]').dataset.li), 1);
    if (sa) {
      const si = Number(button.closest('[data-s]').dataset.s), st = g.steps[si];
      if (sa === 'up') moveItem(g.steps, si, -1);
      if (sa === 'down') moveItem(g.steps, si, 1);
      if (sa === 'remove-image') dropStepImage(st);
      if (sa === 'remove') { dropStepImage(st); g.steps.splice(si, 1); }
      if (sa === 'add-link') st.links.push('');
      if (sa === 'remove-link') st.links.splice(Number(button.closest('[data-li]').dataset.li), 1);
    }
    renderGuides();
    // After "Add a link", put the cursor in the new box.
    if (ga === 'add-link' || sa === 'add-link') {
      const scope = sa ? $('#guides-list').querySelector(`[data-g="${gi}"] [data-s="${button.closest('[data-s]').dataset.s}"]`) : $('#guides-list').querySelector(`[data-g="${gi}"] .guide-links`);
      [...(scope?.querySelectorAll('[data-link]') || [])].pop()?.focus();
    }
  });
}

function renderGuides() {
  $('#guides-list').innerHTML = guides.length ? guides.map((g, gi) => {
    const n = g.steps.length;
    const head = `<div class="guide-edit-head">
        <button type="button" class="guide-edit-toggle" data-ga="toggle" aria-expanded="${g.open}"><span class="guide-edit-name">${esc(g.title.trim() || 'Untitled guide')}</span><small>${esc(GUIDE_KINDS[g.kind] || 'Guide')} · ${n} step${n === 1 ? '' : 's'} · ${g.published ? 'On the website' : 'Draft'}</small></button>
        <span class="row-tools"><button type="button" data-ga="up" aria-label="Move guide up"${gi === 0 ? ' disabled' : ''}>↑</button><button type="button" data-ga="down" aria-label="Move guide down"${gi === guides.length - 1 ? ' disabled' : ''}>↓</button></span>
      </div>`;
    if (!g.open) return `<div class="guide-edit" data-g="${gi}">${head}</div>`;
    const steps = g.steps.map((st, si) => {
      const pic = st.preview || st.image_url;
      return `<div class="step-edit" data-s="${si}">
        <div class="step-edit-head"><b>Step ${si + 1}</b><span class="row-tools"><button type="button" data-sa="up" aria-label="Move step up"${si === 0 ? ' disabled' : ''}>↑</button><button type="button" data-sa="down" aria-label="Move step down"${si === n - 1 ? ' disabled' : ''}>↓</button><button type="button" class="delete" data-sa="remove">Remove step</button></span></div>
        <label>Step heading <small>Optional</small><input data-sk="title" value="${esc(st.title)}" maxlength="140" placeholder="Download the installer"></label>
        <label>What to do<textarea data-sk="text" rows="4" maxlength="6000" placeholder="Explain this step in plain words.">${esc(st.text)}</textarea></label>
        <div class="field-block"><span class="field-label">Links for this step <small>Optional. Add as many as you like: YouTube, TikTok, Instagram or any link. YouTube videos and playlists play right on the guide page; other links open in a new tab.</small></span>${linksEdit(st.links, 'sa')}</div>
        <div class="step-pic">${pic ? `<img src="${esc(pic)}" alt="Picture for step ${si + 1}"><button type="button" class="delete" data-sa="remove-image">Remove picture</button>` : ''}<label class="add-file">${pic ? 'Replace picture' : 'Add a picture'}<input data-sk="file" type="file" accept="image/*"></label>${st.file ? '<small>Uploads when you save.</small>' : ''}</div>
      </div>`;
    }).join('');
    return `<div class="guide-edit is-open" data-g="${gi}">${head}
      <div class="guide-edit-body">
        <div class="form-two"><label>Guide title<input data-gk="title" value="${esc(g.title)}" maxlength="120" placeholder="Installing ${esc($('#project-form').elements.name.value || 'the app')}"></label>
        <label>Kind<select data-gk="kind">${Object.entries(GUIDE_KINDS).map(([k, label]) => `<option value="${k}"${k === g.kind ? ' selected' : ''}>${label}</option>`).join('')}</select></label></div>
        <label>Short description <small>Shown on the guide's card</small><input data-gk="summary" value="${esc(g.summary)}" maxlength="200" placeholder="From download to your first sale, on Mac, Windows or Android."></label>
        <div class="field-block guide-links"><span class="field-label">Guide links <small>Optional. Links for the whole guide, such as your tutorial playlist. Add as many as you like: YouTube, TikTok, Instagram or any link. They show at the top of the guide page.</small></span>${linksEdit(g.links, 'ga')}</div>
        <label class="check-label"><input data-gk="published" type="checkbox"${g.published ? ' checked' : ''}> Show this guide on the website</label>
        <div class="steps-list">${steps || '<p class="empty-note">No steps yet.</p>'}</div>
        <div class="guide-edit-actions"><button type="button" class="portal-secondary" data-ga="add-step">Add a step</button><button type="button" class="dl-remove" data-ga="remove">Remove this guide</button></div>
      </div>
    </div>`;
  }).join('') : '<p class="empty-note">No guides yet.</p>';
}

// ── Questions (FAQ) ──
function setupFaqs() {
  $('#add-faq').addEventListener('click', () => {
    faqs.push({ question: '', answer: '', topic: faqs[faqs.length - 1]?.topic || '' });
    renderFaqs();
    $('#faqs-list').lastElementChild?.querySelector('[data-fk="question"]')?.focus();
  });
  const list = $('#faqs-list');
  list.addEventListener('input', event => {
    const row = event.target.closest('[data-f]'); if (!row || !event.target.dataset.fk) return;
    faqs[Number(row.dataset.f)][event.target.dataset.fk] = event.target.value;
  });
  list.addEventListener('change', event => { if (event.target.dataset.fk === 'topic') renderTopics(); });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-fa]'); if (!button) return;
    const i = Number(button.closest('[data-f]').dataset.f);
    if (button.dataset.fa === 'up') moveItem(faqs, i, -1);
    if (button.dataset.fa === 'down') moveItem(faqs, i, 1);
    if (button.dataset.fa === 'remove') faqs.splice(i, 1);
    renderFaqs();
  });
}
function renderTopics() {
  $('#faq-topics').innerHTML = [...new Set(faqs.map(f => f.topic.trim()).filter(Boolean))].map(t => `<option value="${esc(t)}"></option>`).join('');
}
function renderFaqs() {
  $('#faqs-list').innerHTML = faqs.length ? faqs.map((f, i) => `<div class="faq-edit" data-f="${i}">
      <div class="step-edit-head"><b>Question ${i + 1}</b><span class="row-tools"><button type="button" data-fa="up" aria-label="Move question up"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-fa="down" aria-label="Move question down"${i === faqs.length - 1 ? ' disabled' : ''}>↓</button><button type="button" class="delete" data-fa="remove">Remove</button></span></div>
      <div class="form-two"><label>Question<input data-fk="question" value="${esc(f.question)}" maxlength="240" placeholder="Does Artemis POS need the internet?"></label>
      <label>Topic <small>Optional</small><input data-fk="topic" value="${esc(f.topic)}" maxlength="40" list="faq-topics" placeholder="Getting started"></label></div>
      <label>Answer<textarea data-fk="answer" rows="3" maxlength="4000">${esc(f.answer)}</textarea></label>
    </div>`).join('') : '<p class="empty-note">No questions yet.</p>';
  renderTopics();
}

// ── Videos ──
// Mirrors videoLink() in the website's catalog.js: any http(s) link, with https:// added when it was left off.
// YouTube videos and playlists play right on the page; any other link opens in a new tab.
function videoLink(url) {
  let s = String(url || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s.replace(/^\/+/, '')}`;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : ''; } catch { return ''; }
}
const VIDEO_WARN = 15 * 1024 * 1024;
const videoLimit = () => (mediaGateway ? 95 : 50) * 1024 * 1024;
function setupVideos() {
  const box = $('#demo-edit');
  box.addEventListener('click', event => {
    const mode = event.target.closest('[data-demo-mode]')?.dataset.demoMode;
    if (mode && mode !== demo.mode) { demo.mode = mode; renderDemo(); return; }
    if (event.target.closest('[data-demo-remove]')) {
      if (demo.path) removedPaths.push(demo.path);
      demo = { mode: demo.mode, url: '', path: '', file: null }; renderDemo();
    }
  });
  box.addEventListener('input', event => { if (event.target.dataset.demo === 'url') demo.url = event.target.value; });
  box.addEventListener('change', event => {
    if (event.target.dataset.demo !== 'file') return;
    const file = event.target.files[0] || null, note = box.querySelector('.file-note');
    if (file && !/^video\/(mp4|webm)$/.test(file.type)) { alert('Choose an MP4 or WebM video.'); event.target.value = ''; return; }
    demo.file = file;
    if (!file) return;
    if (file.size > videoLimit()) { note.textContent = `${file.name} is ${formatBytes(file.size)}. Videos can be up to ${formatBytes(videoLimit())}. Make it shorter or smaller.`; note.className = 'file-note error'; }
    else if (file.size > VIDEO_WARN) { note.textContent = `${file.name}, ${formatBytes(file.size)}. That's large for a video that plays for every visitor: it loads slowly on phones. Under 10 MB is best.`; note.className = 'file-note error'; }
    else { note.textContent = `${file.name}, ${formatBytes(file.size)}. Uploads when you save.`; note.className = 'file-note'; }
  });
  $('#add-tutorial').addEventListener('click', () => {
    tutorials.push({ title: '', url: '' }); renderTutorials();
    $('#tutorials-list').lastElementChild?.querySelector('[data-tk="url"]')?.focus();
  });
  const list = $('#tutorials-list');
  list.addEventListener('input', event => {
    const row = event.target.closest('[data-t]'); if (!row || !event.target.dataset.tk) return;
    tutorials[Number(row.dataset.t)][event.target.dataset.tk] = event.target.value;
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-ta]'); if (!button) return;
    const i = Number(button.closest('[data-t]').dataset.t);
    if (button.dataset.ta === 'up') moveItem(tutorials, i, -1);
    if (button.dataset.ta === 'down') moveItem(tutorials, i, 1);
    if (button.dataset.ta === 'remove') tutorials.splice(i, 1);
    renderTutorials();
  });
}
function renderDemo() {
  const current = demo.path ? `Current video: ${esc(demo.url.split('/').pop())}. Choose a new one to replace it.` : '';
  $('#demo-edit').innerHTML = `<b class="demo-label">Demo video</b>
    <div class="seg" role="group" aria-label="Where the demo video is"><button type="button" data-demo-mode="file" aria-pressed="${demo.mode === 'file'}">Upload a file</button><button type="button" data-demo-mode="link" aria-pressed="${demo.mode === 'link'}">Paste a link</button></div>
    ${demo.mode === 'file'
      ? `<label>Video file <small>MP4 or WebM</small><input data-demo="file" type="file" accept="video/mp4,video/webm"></label><p class="file-note">${current}</p>`
      : `<label>Video link <small>For example from Cloudflare R2, or a file on your website</small><input data-demo="url" type="url" value="${esc(demo.path ? '' : demo.url)}" placeholder="https://…/demo.mp4"></label>`}
    ${demo.url || demo.file ? '<button type="button" class="dl-remove" data-demo-remove>Remove the demo video</button>' : ''}`;
}
// Extra buttons under the download button, any number, in order.
function renderButtons() {
  $('#buttons-list').innerHTML = extraButtons.length ? extraButtons.map((b, i) => `<div class="faq-edit" data-b="${i}">
      <div class="step-edit-head"><b>Button ${i + 1}</b><span class="row-tools"><button type="button" data-ba="up" aria-label="Move button up"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-ba="down" aria-label="Move button down"${i === extraButtons.length - 1 ? ' disabled' : ''}>↓</button><button type="button" class="delete" data-ba="remove">Remove</button></span></div>
      <div class="form-two"><label>Button text<input data-bk="label" value="${esc(b.label)}" maxlength="40" placeholder="For example: Open Observatory"></label>
      <label>Link<input data-bk="url" type="url" value="${esc(b.url)}" placeholder="https://…"></label></div>
    </div>`).join('') : '<p class="empty-note">No extra buttons.</p>';
}
function wireButtons() {
  $('#add-button').addEventListener('click', () => {
    extraButtons.push({ label: '', url: '' }); renderButtons();
    $('#buttons-list').lastElementChild?.querySelector('[data-bk="label"]')?.focus();
  });
  const list = $('#buttons-list');
  list.addEventListener('input', event => {
    const row = event.target.closest('[data-b]'); if (!row || !event.target.dataset.bk) return;
    extraButtons[Number(row.dataset.b)][event.target.dataset.bk] = event.target.value;
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-ba]'); if (!button) return;
    const i = Number(button.closest('[data-b]').dataset.b);
    if (button.dataset.ba === 'up') moveItem(extraButtons, i, -1);
    if (button.dataset.ba === 'down') moveItem(extraButtons, i, 1);
    if (button.dataset.ba === 'remove') extraButtons.splice(i, 1);
    renderButtons();
  });
}
function renderTutorials() {
  $('#tutorials-list').innerHTML = tutorials.length ? tutorials.map((t, i) => `<div class="faq-edit" data-t="${i}">
      <div class="step-edit-head"><b>Video ${i + 1}</b><span class="row-tools"><button type="button" data-ta="up" aria-label="Move video up"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-ta="down" aria-label="Move video down"${i === tutorials.length - 1 ? ' disabled' : ''}>↓</button><button type="button" class="delete" data-ta="remove">Remove</button></span></div>
      <div class="form-two"><label>Video link<input data-tk="url" type="url" value="${esc(t.url)}" placeholder="https://www.youtube.com/watch?v=… or a playlist link"></label>
      <label>Title<input data-tk="title" value="${esc(t.title)}" maxlength="120" placeholder="Taking your first sale"></label></div>
    </div>`).join('') : '<p class="empty-note">No video tutorials yet.</p>';
}

// ── Save ──
async function saveProject(event) {
  event.preventDefault(); if (!currentUser) return;
  const form = event.currentTarget, fd = new FormData(form), button = form.querySelector('[type=submit]'), msg = $('#save-message');
  const name = String(fd.get('name') || '').trim();
  const id = String(fd.get('id') || slugify(name));
  if (!name || !id) { say(msg, 'Enter a project name.', 'error'); form.elements.name.focus(); return; }
  if (!String(fd.get('summary') || '').trim()) { say(msg, 'Add a short card description.', 'error'); form.elements.summary.focus(); return; }
  if (!String(fd.get('category') || '').trim()) { say(msg, 'Choose a collection, or type a new one.', 'error'); form.elements.category.focus(); return; }
  const tooBig = downloads.find(d => d.mode === 'file' && d.file && d.file.size > MAX_UPLOAD);
  if (tooBig) { say(msg, `${tooBig.file.name} is over 50 MB. Put it on GitHub Releases and paste the link instead.`, 'error'); return; }
  const emptyLink = downloads.find(d => d.mode === 'link' && !/^https?:\/\//i.test(String(d.url || '').trim()));
  if (emptyLink) { say(msg, 'One of the downloads has no link. Paste a link that starts with https://, or remove it.', 'error'); return; }
  const emptyFile = downloads.find(d => d.mode === 'file' && !d.file && !d.path);
  if (emptyFile) { say(msg, 'One of the downloads has no file. Choose a file, or remove it.', 'error'); return; }
  const untitled = guides.findIndex(g => !g.title.trim());
  if (untitled >= 0) { guides[untitled].open = true; renderGuides(); say(msg, `Guide ${untitled + 1} needs a title.`, 'error'); return; }
  const emptyGuide = guides.find(g => g.published && !g.steps.some(st => st.title.trim() || st.text.trim() || st.file || st.image_url));
  if (emptyGuide) { say(msg, `“${emptyGuide.title}” has no steps yet. Add at least one, or switch it to a draft.`, 'error'); return; }
  tutorials = tutorials.filter(t => t.url.trim() || t.title.trim());
  const badTutorial = tutorials.findIndex(t => !videoLink(t.url));
  const badButton = extraButtons.findIndex(b => (b.label.trim() || b.url.trim()) && (!b.label.trim() || !/^https:\/\//i.test(b.url.trim())));
  if (badButton >= 0) { renderButtons(); say(msg, `Button ${badButton + 1} needs both text and a link starting with https://.`, 'error'); return; }
  if (badTutorial >= 0) { renderTutorials(); say(msg, `Video ${badTutorial + 1} needs a link, such as https://www.youtube.com/watch?v=…`, 'error'); return; }
  if (demo.mode === 'link' && demo.url.trim() && !/^https:\/\//i.test(demo.url.trim())) { say(msg, 'The demo video link must start with https://', 'error'); return; }
  if (demo.mode === 'file' && demo.file && demo.file.size > videoLimit()) { say(msg, `${demo.file.name} is over ${formatBytes(videoLimit())}. Make it shorter or smaller.`, 'error'); return; }
  const badLink = u => u.trim() && !videoLink(u);
  const badGuideLink = guides.find(g => g.links.some(badLink));
  if (badGuideLink) { badGuideLink.open = true; renderGuides(); say(msg, `A guide link in “${badGuideLink.title}” isn't a web link. Paste the full link, starting with https://`, 'error'); return; }
  const badStepGuide = guides.find(g => g.steps.some(st => st.links.some(badLink)));
  if (badStepGuide) {
    const n = badStepGuide.steps.findIndex(st => st.links.some(badLink)) + 1;
    badStepGuide.open = true; renderGuides(); say(msg, `A link in step ${n} of “${badStepGuide.title}” isn't a web link. Paste the full link, starting with https://`, 'error'); return;
  }
  faqs = faqs.filter(f => f.question.trim() || f.answer.trim());
  const halfFaq = faqs.findIndex(f => !f.question.trim() || !f.answer.trim());
  if (halfFaq >= 0) { renderFaqs(); say(msg, `Question ${halfFaq + 1} needs both a question and an answer.`, 'error'); return; }

  button.disabled = true;
  try {
    const uploads = [fd.get('artwork')?.size ? 1 : 0, shots.filter(s => s.file).length, downloads.filter(d => d.mode === 'file' && d.file).length, guides.flatMap(g => g.steps).filter(st => st.file).length, demo.mode === 'file' && demo.file ? 1 : 0].reduce((a, b) => a + b, 0);
    let done = 0;
    const step = label => say(msg, `Uploading ${++done} of ${uploads}: ${label}…`);
    if (!uploads) say(msg, 'Saving…');

    let art = null;
    if (fd.get('artwork')?.size) { step(fd.get('artwork').name); art = await uploadFile(fd.get('artwork'), id, 'artwork'); if (form.dataset.artworkPath) removedPaths.push(form.dataset.artworkPath); }

    const savedShots = [];
    for (const s of shots) {
      if (s.file) { step(s.file.name); savedShots.push(await uploadFile(s.file, id, 'screenshot')); }
      else savedShots.push({ url: s.url, path: s.path || null });
    }

    const savedDownloads = [];
    for (const d of downloads) {
      const base = { platform: d.platform, label: String(d.label || '').trim() };
      if (d.mode === 'link') {
        if (d.path) removedPaths.push(d.path);
        const url = String(d.url).trim();
        let fileName = '';
        try { fileName = decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); } catch {}
        savedDownloads.push({ ...base, url, file_name: /\.[a-z0-9]{2,8}$/i.test(fileName) ? fileName : '' });
      } else if (d.file) {
        step(d.file.name);
        const up = await uploadFile(d.file, id, 'release');
        if (d.path) removedPaths.push(d.path);
        savedDownloads.push({ ...base, url: up.url, path: up.path, file_name: d.file.name, size: d.file.size });
      } else savedDownloads.push({ ...base, url: d.url, path: d.path, file_name: d.file_name || '', size: d.size || null });
    }

    // Each guide keeps its web address (slug) once saved, so links to it keep working if the title changes.
    const usedSlugs = new Set(guides.map(g => g.slug).filter(Boolean));
    const savedGuides = [];
    for (const g of guides) {
      let slug = g.slug;
      if (!slug) {
        const base = slugify(g.title) || 'guide'; slug = base;
        for (let n = 2; usedSlugs.has(slug); n++) slug = `${base}-${n}`;
        usedSlugs.add(slug);
      }
      const steps = [];
      for (const st of g.steps) {
        let image = { image_url: st.image_url || '', image_path: st.image_path || '' };
        if (st.file) { step(st.file.name); const up = await uploadFile(st.file, id, 'guide'); image = { image_url: up.url, image_path: up.path }; }
        const links = cleanLinks(st.links);
        if (st.title.trim() || st.text.trim() || image.image_url || links.length) steps.push({ title: st.title.trim(), text: st.text.trim(), video_urls: links, video_url: links[0] || '', ...image });
      }
      const guideLinks = cleanLinks(g.links);
      savedGuides.push({ slug, title: g.title.trim(), summary: g.summary.trim(), video_urls: guideLinks, video_url: guideLinks[0] || '', kind: g.kind, published: !!g.published, steps });
    }
    const savedFaqs = faqs.map(f => ({ question: f.question.trim(), answer: f.answer.trim(), topic: f.topic.trim() }));
    let savedDemo = null;
    if (demo.mode === 'file' && demo.file) {
      step(demo.file.name);
      const up = await uploadVideo(demo.file, id);
      if (demo.path) removedPaths.push(demo.path);
      savedDemo = { url: up.url, path: up.path };
    } else if (demo.mode === 'link' && demo.url.trim()) {
      if (demo.path) removedPaths.push(demo.path);
      savedDemo = { url: demo.url.trim(), path: null };
    } else if (demo.mode === 'file' && demo.path) savedDemo = { url: demo.url, path: demo.path };
    if (!savedDemo && demo.path) removedPaths.push(demo.path); // switched to an empty link: tidy the old upload
    const savedTutorials = tutorials.map(t => ({ title: t.title.trim(), url: videoLink(t.url) }));

    const stores = {};
    for (const key of STORE_KEYS) { const v = String(fd.get(`store_${key}`) || '').trim(); if (v) stores[key] = v; }
    // "Open a link" projects (web apps, sites) are marked inside store_links; the link itself is the Web app address.
    if (fd.get('delivery') === 'link') stores.delivery = 'link';
    // Extra buttons under the download button (for example the payment gateway and the Observatory).
    stores.buttons = extraButtons.map(b => ({ label: b.label.trim().slice(0, 40), url: b.url.trim() })).filter(b => b.label || b.url);
    // Concept date, planned release date and planned systems, also kept in store_links so no database change is needed.
    if (fd.get('concept_on')) stores.concept_on = String(fd.get('concept_on'));
    if (fd.get('planned_on')) stores.planned_on = String(fd.get('planned_on'));
    const planned = String(fd.get('planned_platforms') || '').split(',').map(v => v.trim()).filter(Boolean);
    if (planned.length) stores.planned_platforms = planned;
    // Who made it, kept in store_links too. Nothing is saved for Artemis Studios' own products.
    const creditKind = String(fd.get('credit_kind') || 'studio');
    if (creditKind !== 'studio') stores.credit = { kind: creditKind, company: String(fd.get('credit_company') || '').trim(), url: String(fd.get('credit_url') || '').trim(), role: String(fd.get('credit_role') || '').trim(), own_page: fd.get('credit_page') === 'on' };

    const row = {
      id, name, category: collectionValue(fd.get('category')), phase: fd.get('phase'), summary: String(fd.get('summary') || '').trim(),
      description: String(fd.get('description') || '').trim(), features: lines(fd.get('features')),
      platforms: String(fd.get('platforms') || '').split(',').map(v => v.trim()).filter(Boolean), type: String(fd.get('type') || '').trim(),
      project_url: String(fd.get('projectUrl') || '').trim() || null,
      artwork_url: art?.url || form.dataset.artworkUrl || null, artwork_path: art?.path || form.dataset.artworkPath || null,
      screenshots: savedShots, downloads: savedDownloads, store_links: stores, guides: savedGuides, faqs: savedFaqs, demo_video: savedDemo, videos: savedTutorials,
      version: String(fd.get('version') || '').trim() || null, released_on: fd.get('released_on') || null,
      requirements: lines(fd.get('requirements')), release_notes: String(fd.get('release_notes') || '').trim(),
      // Older copies of the site read these two.
      download_url: savedDownloads[0]?.url || null, download_path: savedDownloads[0]?.path || null,
      published: fd.get('published') === 'on', accent: 'violet', glyph: '✳', updated_at: new Date().toISOString(),
    };
    const { error } = await client.from('projects').upsert(row, { onConflict: 'id' });
    if (error) throw error;

    // Tidy up files that were replaced or removed. If this fails the project is still saved.
    const keep = new Set([row.artwork_path, ...savedShots.map(s => s.path), ...savedDownloads.map(d => d.path), ...savedGuides.flatMap(g => g.steps.map(st => st.image_path)), savedDemo?.path].filter(Boolean));
    const stale = [...new Set(removedPaths)].filter(p => p && !keep.has(p));
    if (stale.length) await removeStored(stale).catch(() => {});

    resetForm(false);
    say(msg, `${name} saved.`, 'success');
    const view = $('#view-page'); view.href = `project.html?id=${encodeURIComponent(id)}`; view.hidden = false;
    await loadAdminProjects();
  } catch (error) {
    const missingColumn = error?.code === 'PGRST204' || /schema cache|column .* does not exist/i.test(error?.message || '');
    say(msg, missingColumn ? NEEDS_UPDATE : (error.message || 'Could not save this project.'), 'error');
  } finally { button.disabled = false; }
}

// ── Download a file, or open a link ──
// Who made it: Artemis Studios alone, for a client, with a partner, helped build, or a template.
var CREDIT_SHORT = { client: 'client work', partner: 'partner work', helped: 'helped build', template: 'template' };
function showCredit() {
  const form = $('#project-form'), kind = form.elements.credit_kind.value;
  $('#credit-more').hidden = kind === 'studio';
  $('#credit-who').hidden = $('#credit-role-wrap').hidden = kind === 'template';
  $('#credit-company-label').textContent = ({ partner: 'Who we built it with', helped: 'Whose project it is' })[kind] || 'Who it was for';
  $('#credit-page-hint').hidden = form.elements.credit_page.checked;
}
function showDelivery() {
  const link = $('#project-form').querySelector('input[name="delivery"]:checked')?.value === 'link';
  $('#link-block').hidden = !link; $('#download-block').hidden = link;
}

// ── Downloads and visits (counted by the gateway, src/stats.js) ──
let statProjects = [];
const recentText = c => c.recent !== c.total ? ` (${c.recent.toLocaleString()} in the last 30 days)` : '';
async function loadStats() {
  const box = $('#stats');
  if (!mediaGateway) { box.innerHTML = '<p>Counting needs the gateway address in portal-config.js.</p>'; return; }
  box.innerHTML = '<p>Loading counts…</p>';
  try {
    const response = await fetch(`${mediaGateway}/api/stats`, { headers: { Authorization: `Bearer ${await sessionToken()}` } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Could not load the counts.');
    const rows = statProjects.map(p => {
      const c = result.projects?.[p.id] || { views: { total: 0, recent: 0 }, links: { total: 0, recent: 0 }, downloads: { total: 0, recent: 0, byPlatform: {} } };
      const isLink = p.store_links?.delivery === 'link';
      const lines = [`Page views: ${c.views.total.toLocaleString()}${recentText(c.views)}`];
      if (isLink || c.links.total) lines.push(`Link opens: ${c.links.total.toLocaleString()}${recentText(c.links)}`);
      if (!isLink || c.downloads.total) {
        const parts = Object.entries(c.downloads.byPlatform).sort((a, b) => b[1].total - a[1].total).map(([k, v]) => `${PLATFORMS[k]?.label || k} ${v.total.toLocaleString()}`);
        lines.push(`Download clicks: ${c.downloads.total.toLocaleString()}${recentText(c.downloads)}${parts.length ? ` · ${parts.join(', ')}` : ''}`);
      }
      for (const g of result.github?.[p.id] || []) {
        const total = g.releases.reduce((sum, r) => sum + r.files.reduce((a, f) => a + f.downloads, 0), 0);
        const latest = g.releases[0];
        lines.push(`GitHub downloads: ${total.toLocaleString()} in all${latest ? ` · ${latest.tag}: ${latest.files.map(f => `${f.name} ${f.downloads}`).join(', ')}` : ''}`);
      }
      return `<article class="stats-row"><b>${esc(p.name)}</b>${lines.map(l => `<small>${esc(l)}</small>`).join('')}</article>`;
    });
    box.innerHTML = rows.join('') || '<p>No projects yet.</p>';
  } catch (error) { box.innerHTML = `<p class="form-message error">${esc(error.message)}</p>`; }
}

// ── Project list ──
// Whether GitHub has written each project's full page on the website yet (it does every 10 minutes).
const SITE = 'https://artemisstudios.dev';
async function showPageStatus(list, data) {
  let pages = null;
  try { const r = await fetch(`${SITE}/pages.json?t=${Date.now()}`, { cache: 'no-store' }); if (r.ok) pages = (await r.json()).pages || {}; } catch { pages = null; }
  for (const p of data) {
    const el = list.querySelector(`[data-ps="${CSS.escape(p.id)}"]`); if (!el) continue;
    const page = pages?.[p.id];
    if (!p.published) { el.textContent = ''; continue; }
    if (p.store_links?.credit && p.store_links.credit.own_page === false) { el.textContent = 'Card only, no page of its own'; continue; }
    if (!pages) { el.textContent = 'Full page: couldn\'t check the website'; continue; }
    const fresh = page && new Date(page.updated).getTime() >= new Date(p.updated_at).getTime() - 1000;
    el.className = `page-status ${page && fresh ? 'ok' : 'wait'}`;
    el.innerHTML = page && fresh ? `Full page: ready · <a href="${SITE}/${encodeURIComponent(page.file)}" target="_blank" rel="noopener">${esc(page.file)}</a>`
      : page ? 'Full page: updating with your latest changes, within about 15 minutes' : 'Full page: not yet, GitHub writes it within about 15 minutes';
  }
}
async function loadAdminProjects() {
  const list = $('#admin-projects'); list.innerHTML = '<p>Loading projects…</p>';
  const { data, error } = await client.from('projects').select('*').order('updated_at', { ascending: false });
  if (error) { list.innerHTML = `<p class="form-message error">${esc(error.message)}</p>`; return; }
  usedCollections = (data || []).map(p => p.category); renderCollections();
  statProjects = data || []; loadStats();
  if (!data?.length) { list.innerHTML = '<p>No projects yet. Add your first project using the form.</p>'; return; }
  list.innerHTML = data.map(p => {
    const nd = (p.downloads || []).length, ns = (p.screenshots || []).length, ng = (p.guides || []).length, nf = (p.faqs || []).length;
    const extras = [nd && `${nd} download${nd === 1 ? '' : 's'}`, ns && `${ns} screenshot${ns === 1 ? '' : 's'}`, ng && `${ng} guide${ng === 1 ? '' : 's'}`, p.demo_video?.url && 'demo video', (p.videos || []).length && `${p.videos.length} video${p.videos.length === 1 ? '' : 's'}`, nf && `${nf} question${nf === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
    return `<article class="admin-project-row"><div class="admin-project-placeholder">${p.artwork_url ? `<img src="${esc(p.artwork_url)}" alt="" width="44" height="44" loading="lazy" decoding="async">` : '✳'}</div><div class="admin-project-info"><b>${esc(p.name)}</b><small>${esc(collectionName(p.category))} · ${esc(CREDIT_SHORT[p.store_links?.credit?.kind] || p.phase)} · ${p.published ? 'Published' : 'Draft'}${extras ? ` · ${extras}` : ''}</small><small class="page-status" data-ps="${esc(p.id)}"></small></div><div class="row-actions"><a href="project.html?id=${encodeURIComponent(p.id)}" target="_blank">View</a><button type="button" data-edit="${esc(p.id)}">Edit</button><button type="button" class="delete" data-delete="${esc(p.id)}">Delete</button></div></article>`;
  }).join('');
  list.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => editProject(data.find(p => p.id === button.dataset.edit))));
  list.querySelectorAll('[data-delete]').forEach(button => button.addEventListener('click', () => deleteProject(data.find(p => p.id === button.dataset.delete))));
  void showPageStatus(list, data);
}

function editProject(p) {
  if (!p) return; resetForm(); const form = $('#project-form');
  const values = {
    id: p.id, name: p.name, category: collectionName(p.category), phase: p.phase, summary: p.summary, description: p.description,
    features: (p.features || []).join('\n'), platforms: (p.platforms || []).join(', '), type: p.type, projectUrl: p.project_url || '',
    version: p.version || '', released_on: p.released_on || '', requirements: (p.requirements || []).join('\n'), release_notes: p.release_notes || '',
    concept_on: p.store_links?.concept_on || '', planned_on: p.store_links?.planned_on || '',
    planned_platforms: Array.isArray(p.store_links?.planned_platforms) ? p.store_links.planned_platforms.join(', ') : '',
  };
  for (const key of STORE_KEYS) values[`store_${key}`] = p.store_links?.[key] || '';
  // Artemis POS had these two built into the website before they could be edited here.
  extraButtons = (Array.isArray(p.store_links?.buttons) ? p.store_links.buttons : p.id === 'artemis-pos'
    ? [{ label: 'Open Payment Gateway', url: 'https://artemis-gateway.artemisstudios.workers.dev/gateway/' }, { label: 'Open Observatory', url: 'https://artemis-observatory.artemis-studios.workers.dev/observatory/' }] : [])
    .filter(Boolean).map(b => ({ label: String(b.label || ''), url: String(b.url || '') }));
  for (const [key, value] of Object.entries(values)) if (form.elements[key]) form.elements[key].value = value ?? '';
  form.querySelector(`input[name="delivery"][value="${p.store_links?.delivery === 'link' ? 'link' : 'download'}"]`).checked = true; showDelivery();
  form.elements.published.checked = p.published;
  const credit = p.store_links?.credit || {};
  form.elements.credit_kind.value = ['client', 'partner', 'helped', 'template'].includes(credit.kind) ? credit.kind : 'studio';
  form.elements.credit_company.value = credit.company || ''; form.elements.credit_url.value = credit.url || ''; form.elements.credit_role.value = credit.role || '';
  form.elements.credit_page.checked = credit.own_page !== false; showCredit();
  form.dataset.artworkUrl = p.artwork_url || ''; form.dataset.artworkPath = p.artwork_path || '';
  shots = (p.screenshots || []).filter(s => s?.url).map(s => ({ url: s.url, path: s.path || null }));
  const saved = (p.downloads || []).filter(d => d?.url);
  if (!saved.length && p.download_url) saved.push({ platform: 'other', label: 'Download', url: p.download_url, path: p.download_path });
  downloads = saved.map(d => ({ ...d, platform: PLATFORMS[d.platform] ? d.platform : 'other', mode: d.path ? 'file' : 'link' }));
  guides = (p.guides || []).filter(Boolean).map(g => ({ slug: g.slug || '', title: g.title || '', summary: g.summary || '', links: linksFrom(g), kind: GUIDE_KINDS[g.kind] ? g.kind : 'howto', published: g.published !== false, open: false, steps: (g.steps || []).map(st => ({ title: st.title || '', text: st.text || '', links: linksFrom(st), image_url: st.image_url || '', image_path: st.image_path || '' })) }));
  faqs = (p.faqs || []).filter(Boolean).map(f => ({ question: f.question || '', answer: f.answer || '', topic: f.topic || '' }));
  demo = p.demo_video?.url ? { mode: p.demo_video.path ? 'file' : 'link', url: p.demo_video.url, path: p.demo_video.path || '', file: null } : { mode: 'file', url: '', path: '', file: null };
  tutorials = (p.videos || []).filter(Boolean).map(v => ({ title: v.title || '', url: v.url || '' }));
  renderShots(); renderDownloads(); renderGuides(); renderFaqs(); renderDemo(); renderTutorials(); renderButtons();
  $('#form-title').textContent = `Edit ${p.name}`; $('#cancel-edit').hidden = false;
  const view = $('#view-page'); view.href = `project.html?id=${encodeURIComponent(p.id)}`; view.hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function resetForm(clearMessage = true) {
  const form = $('#project-form'); form.reset(); form.elements.id.value = ''; delete form.dataset.artworkUrl; delete form.dataset.artworkPath;
  shots.forEach(s => s.preview && URL.revokeObjectURL(s.preview));
  guides.forEach(g => g.steps.forEach(st => st.preview && URL.revokeObjectURL(st.preview)));
  shots = []; downloads = []; removedPaths = []; guides = []; faqs = []; tutorials = []; extraButtons = [];
  demo = { mode: 'file', url: '', path: '', file: null };
  renderShots(); renderDownloads(); renderGuides(); renderFaqs(); renderDemo(); renderTutorials(); renderButtons(); showDelivery(); showCredit();
  $('#form-title').textContent = 'Add a project'; $('#cancel-edit').hidden = true; $('#view-page').hidden = true;
  if (clearMessage) say($('#save-message'), '');
}
async function deleteProject(p) {
  if (!p || !confirm(`Delete “${p.name}” from the project library? Its uploaded pictures and files are deleted too. This can't be undone.`)) return;
  const paths = [...new Set([p.artwork_path, p.download_path, ...(p.screenshots || []).map(s => s?.path), ...(p.downloads || []).map(d => d?.path), ...(p.guides || []).flatMap(g => (g?.steps || []).map(st => st?.image_path)), p.demo_video?.path].filter(Boolean))];
  if (paths.length) { const errors = await removeStored(paths); if (errors.length) { alert(`Could not remove its uploaded files: ${errors.join(' ')}`); return; } }
  const { error } = await client.from('projects').delete().eq('id', p.id);
  if (error) alert(error.message); else await loadAdminProjects();
}

// ── Messages from the contact page ──
const TOPICS = { general: 'General question', support: 'Help with a product', bug: "Something isn't working", business: 'Business or partnership', press: 'Press' };
// ── Backup: everything the Portal stores, in one file (projects, contact details, messages, file list) ──
async function downloadBackup() {
  const button = $('#download-backup'), message = $('#backup-message');
  button.disabled = true; say(message, 'Preparing the backup…');
  try {
    const read = async table => { const { data, error } = await client.from(table).select('*'); if (error) throw new Error(`${table}: ${error.message}`); return data || []; };
    const files = [];
    const walk = async prefix => {
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await client.storage.from('project-files').list(prefix, { limit: 1000, offset });
        if (error) throw new Error(`files: ${error.message}`);
        for (const item of data || []) {
          const path = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.id) files.push({ path, size: item.metadata?.size ?? null, url: client.storage.from('project-files').getPublicUrl(path).data.publicUrl });
          else await walk(path);
        }
        if (!data || data.length < 1000) break;
      }
    };
    const [projects, siteDetails, messages] = await Promise.all([read('projects'), read('site_details'), read('contact_messages')]);
    await walk('');
    const backup = { kind: 'artemis-studio-portal-backup', version: 1, savedAt: new Date().toISOString(), projects, siteDetails, messages, files };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob);
    link.download = `artemis-portal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    say(message, `Saved: ${projects.length} projects, ${messages.length} messages, ${files.length} files listed.`, 'success');
  } catch (error) {
    say(message, `The backup did not finish: ${error.message}`, 'error');
  } finally { button.disabled = false; }
}
document.getElementById('download-backup')?.addEventListener('click', () => { void downloadBackup(); });

async function loadInbox() {
  const box = $('#inbox'); box.innerHTML = '<p>Loading messages…</p>';
  const { data, error } = await client.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) {
    box.innerHTML = ['42P01', 'PGRST205'].includes(error.code)
      ? '<p class="form-message">The inbox needs the one-time database update. In Supabase, open SQL Editor, paste everything from <code>supabase-update-project-pages.sql</code> and press Run.</p>'
      : `<p class="form-message error">${esc(error.message)}</p>`;
    return;
  }
  const unread = data.filter(m => !m.is_read).length;
  $('#inbox-title').textContent = unread ? `Messages (${unread} new)` : 'Messages';
  if (!data.length) { box.innerHTML = '<p>No messages yet. They appear here when someone uses the contact page.</p>'; return; }
  const subject = encodeURIComponent('Re: your message to Artemis Studios');
  box.innerHTML = data.map(m => {
    const when = new Date(m.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `<article class="inbox-item${m.is_read ? '' : ' is-unread'}"><header><b>${esc(m.name)}</b><a href="mailto:${esc(m.email)}?subject=${subject}">${esc(m.email)}</a><small>${esc(TOPICS[m.topic] || m.topic)}${m.project_id ? ` · ${esc(m.project_id)}` : ''} · ${esc(when)}</small></header><p>${esc(m.message)}</p><div class="row-actions"><a href="mailto:${esc(m.email)}?subject=${subject}">Reply by email</a><button type="button" data-read="${esc(m.id)}" data-value="${!m.is_read}">${m.is_read ? 'Mark as new' : 'Mark as read'}</button><button type="button" class="delete" data-remove-message="${esc(m.id)}">Delete</button></div></article>`;
  }).join('');
  box.querySelectorAll('[data-read]').forEach(b => b.addEventListener('click', async () => {
    const { error: e } = await client.from('contact_messages').update({ is_read: b.dataset.value === 'true' }).eq('id', b.dataset.read);
    if (e) alert(e.message); else loadInbox();
  }));
  box.querySelectorAll('[data-remove-message]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm("Delete this message? This can't be undone.")) return;
    const { error: e } = await client.from('contact_messages').delete().eq('id', b.dataset.removeMessage);
    if (e) alert(e.message); else loadInbox();
  }));
}

renderShots(); renderDownloads(); renderGuides(); renderFaqs(); renderCollections(); renderDemo(); renderTutorials(); wireButtons(); renderButtons();
start().catch(error => { setupNotice.hidden = false; console.error(error); });


// ── Contact and social links (website footer and contact page) ──
// One row in the site_details table. Tap a platform button to add it, then paste the link or @handle.
let socials = [];  // { platform, value }
function setupSiteDetails() {
  const picker = $('#social-picker');
  if (!picker) return;
  picker.innerHTML = SOCIALS.map(s => `<button type="button" class="social-pick" data-add-social="${s.key}" title="Add ${esc(s.name)}"><span class="social-chip" data-color="${s.color}">${iconSvg(s.svg)}</span>${esc(s.name)}</button>`).join('');
  picker.querySelectorAll('.social-chip').forEach(chip => chip.style.setProperty('--brand', chip.dataset.color));
  picker.addEventListener('click', event => {
    const key = event.target.closest('[data-add-social]')?.dataset.addSocial;
    if (!key) return;
    if (!socials.some(x => x.platform === key)) socials.push({ platform: key, value: '' });
    renderSocials();
    document.querySelector(`[data-social-row="${key}"] input`)?.focus();
  });
  const list = $('#social-list');
  list.addEventListener('input', event => {
    const row = event.target.closest('[data-social-row]');
    if (!row) return;
    const item = socials.find(x => x.platform === row.dataset.socialRow);
    item.value = event.target.value;
    showSocialHint(row, item);
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('button[data-social-action]');
    if (!button) return;
    const i = socials.findIndex(x => x.platform === button.closest('[data-social-row]').dataset.socialRow);
    const action = button.dataset.socialAction;
    if (action === 'remove') socials.splice(i, 1);
    if (action === 'up' && i > 0) [socials[i - 1], socials[i]] = [socials[i], socials[i - 1]];
    if (action === 'down' && i < socials.length - 1) [socials[i + 1], socials[i]] = [socials[i], socials[i + 1]];
    renderSocials();
  });
  $('#site-form').addEventListener('submit', saveSiteDetails);
}
function showSocialHint(row, item) {
  const hint = row.querySelector('.social-hint');
  const url = socialUrl(item.platform, item.value);
  if (!item.value.trim()) { hint.textContent = item.platform === 'whatsapp' ? 'Your WhatsApp number with country code, like +233 24 123 4567, or a wa.me link.' : 'Paste the link to your page, or just your @handle.'; hint.className = 'social-hint'; }
  else if (url) { hint.textContent = `Opens ${url}`; hint.className = 'social-hint ok'; }
  else { hint.textContent = SOCIAL_BY_KEY[item.platform].link ? 'That doesn\'t look like a link or handle. Paste the full link from your browser.' : 'Paste the full link, starting with https://'; hint.className = 'social-hint error'; }
}
function renderSocials() {
  const list = $('#social-list');
  list.innerHTML = socials.map((item, i) => {
    const s = SOCIAL_BY_KEY[item.platform];
    return `<div class="social-row" data-social-row="${s.key}">
      <span class="social-chip" data-color="${s.color}">${iconSvg(s.svg)}</span>
      <label class="social-field">${esc(s.name)}<input value="${esc(item.value)}" maxlength="300" placeholder="${s.key === 'whatsapp' ? '+233 24 123 4567' : s.link ? `https://… or @handle` : 'https://…'}" autocomplete="off" spellcheck="false"><small class="social-hint"></small></label>
      <div class="social-row-actions">
        <button type="button" data-social-action="up" aria-label="Move ${esc(s.name)} up" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" data-social-action="down" aria-label="Move ${esc(s.name)} down" ${i === socials.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" data-social-action="remove" class="delete">Remove</button>
      </div>
    </div>`;
  }).join('') || '<p class="social-empty">No social links yet. Tap a platform above to add one.</p>';
  list.querySelectorAll('.social-chip').forEach(chip => chip.style.setProperty('--brand', chip.dataset.color));
  list.querySelectorAll('[data-social-row]').forEach(row => showSocialHint(row, socials.find(x => x.platform === row.dataset.socialRow)));
  document.querySelectorAll('[data-add-social]').forEach(b => {
    const added = socials.some(x => x.platform === b.dataset.addSocial);
    b.classList.toggle('added', added); b.setAttribute('aria-pressed', String(added));
  });
}
async function loadSiteDetails() {
  const form = $('#site-form');
  if (!form) return;
  const { data, error } = await client.from('site_details').select('email, phone, location, socials').eq('id', 1).maybeSingle();
  if (error) { say($('#site-message'), /site_details|does not exist|schema cache/i.test(error.message) ? 'Run supabase-site-details.sql in Supabase first (SQL Editor), then refresh.' : error.message, 'error'); return; }
  form.elements.email.value = data?.email || '';
  form.elements.phone.value = data?.phone || '';
  form.elements.location.value = data?.location || '';
  socials = (Array.isArray(data?.socials) ? data.socials : []).filter(x => x && SOCIAL_BY_KEY[x.platform]).map(x => ({ platform: x.platform, value: x.url || '' }));
  renderSocials();
}
async function saveSiteDetails(event) {
  event.preventDefault();
  const form = event.currentTarget, msg = $('#site-message');
  const email = form.elements.email.value.trim(), phone = form.elements.phone.value.trim(), location = form.elements.location.value.trim();
  if (email && !emailOk(email)) { say(msg, 'Check the contact email.', 'error'); return; }
  if (phone && !phoneHref(phone)) { say(msg, 'Check the phone number: digits only, with the country code, like +233 24 123 4567.', 'error'); return; }
  const filled = socials.filter(x => x.value.trim());
  const bad = filled.find(x => !socialUrl(x.platform, x.value));
  if (bad) { say(msg, `Check the ${SOCIAL_BY_KEY[bad.platform].name} link.`, 'error'); return; }
  const saved = filled.map(x => ({ platform: x.platform, url: socialUrl(x.platform, x.value) }));
  say(msg, 'Saving…');
  const { error } = await client.from('site_details').upsert({ id: 1, email, phone, location, socials: saved, updated_at: new Date().toISOString() });
  if (error) { say(msg, error.message, 'error'); return; }
  socials = saved.map(x => ({ platform: x.platform, value: x.url }));
  renderSocials();
  say(msg, 'Saved. The website shows the new details the next time a page is opened.', 'success');
}
