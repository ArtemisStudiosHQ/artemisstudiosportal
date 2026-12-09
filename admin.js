import { PLATFORMS, STORES, formatBytes } from './catalog.js';

const $ = selector => document.querySelector(selector);
const setupNotice = $('#setup-notice'), loginPanel = $('#login-panel'), managerPanel = $('#manager-panel');
let client, currentUser;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say = (node, message, kind = '') => { node.textContent = message; node.className = `form-message ${kind}`; };
const slugify = value => value.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
const lines = value => String(value || '').split('\n').map(v => v.trim()).filter(Boolean);
const MAX_UPLOAD = 50 * 1024 * 1024;
const NEEDS_UPDATE = 'The database needs a one-time update for screenshots and downloads. In Supabase, open SQL Editor, paste everything from supabase-update-project-pages.sql and press Run. Then save again.';
const STORE_KEYS = Object.keys(STORES);

// What's being edited: screenshots and downloads live here until "Save project".
let shots = [];       // { url, path } saved, or { file, preview } new
let downloads = [];   // { platform, label, url, path, file_name, size, mode, file }
let removedPaths = [];

async function start() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = await import('./supabase-config.js');
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) { setupNotice.hidden = false; return; }
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.45.4');
  client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  $('#login-form').addEventListener('submit', signIn);
  $('#logout-button').addEventListener('click', async () => { await client.auth.signOut(); showLogin(); });
  $('#project-form').addEventListener('submit', saveProject);
  $('#cancel-edit').addEventListener('click', () => resetForm());
  $('#refresh-button').addEventListener('click', loadAdminProjects);
  $('#refresh-inbox').addEventListener('click', loadInbox);
  setupShots();
  setupDownloads();
  const { data: { session } } = await client.auth.getSession();
  if (session) await verifyAdmin(session.user); else showLogin();
  client.auth.onAuthStateChange((_event, sessionNow) => { if (!sessionNow) showLogin(); });
}

function showLogin(message = '') { currentUser = null; loginPanel.hidden = false; managerPanel.hidden = true; if (message) say($('#login-message'), message, 'error'); }
async function verifyAdmin(user) {
  const { data, error } = await client.from('studio_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (error || !data) { await client.auth.signOut(); showLogin('This account is not authorized for the studio portal.'); return; }
  currentUser = user; loginPanel.hidden = true; managerPanel.hidden = false;
  await Promise.all([loadAdminProjects(), loadInbox()]);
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
  await verifyAdmin(data.user);
}

async function uploadFile(file, projectId, kind) {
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

// ── Save ──
async function saveProject(event) {
  event.preventDefault(); if (!currentUser) return;
  const form = event.currentTarget, fd = new FormData(form), button = form.querySelector('[type=submit]'), msg = $('#save-message');
  const name = String(fd.get('name') || '').trim();
  const id = String(fd.get('id') || slugify(name));
  if (!name || !id) { say(msg, 'Enter a project name.', 'error'); form.elements.name.focus(); return; }
  if (!String(fd.get('summary') || '').trim()) { say(msg, 'Add a short card description.', 'error'); form.elements.summary.focus(); return; }
  const tooBig = downloads.find(d => d.mode === 'file' && d.file && d.file.size > MAX_UPLOAD);
  if (tooBig) { say(msg, `${tooBig.file.name} is over 50 MB. Put it on GitHub Releases and paste the link instead.`, 'error'); return; }
  const emptyLink = downloads.find(d => d.mode === 'link' && !/^https?:\/\//i.test(String(d.url || '').trim()));
  if (emptyLink) { say(msg, 'One of the downloads has no link. Paste a link that starts with https://, or remove it.', 'error'); return; }
  const emptyFile = downloads.find(d => d.mode === 'file' && !d.file && !d.path);
  if (emptyFile) { say(msg, 'One of the downloads has no file. Choose a file, or remove it.', 'error'); return; }

  button.disabled = true;
  try {
    const uploads = [fd.get('artwork')?.size ? 1 : 0, shots.filter(s => s.file).length, downloads.filter(d => d.mode === 'file' && d.file).length].reduce((a, b) => a + b, 0);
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

    const stores = {};
    for (const key of STORE_KEYS) { const v = String(fd.get(`store_${key}`) || '').trim(); if (v) stores[key] = v; }

    const row = {
      id, name, category: fd.get('category'), phase: fd.get('phase'), summary: String(fd.get('summary') || '').trim(),
      description: String(fd.get('description') || '').trim(), features: lines(fd.get('features')),
      platforms: String(fd.get('platforms') || '').split(',').map(v => v.trim()).filter(Boolean), type: String(fd.get('type') || '').trim(),
      project_url: String(fd.get('projectUrl') || '').trim() || null,
      artwork_url: art?.url || form.dataset.artworkUrl || null, artwork_path: art?.path || form.dataset.artworkPath || null,
      screenshots: savedShots, downloads: savedDownloads, store_links: stores,
      version: String(fd.get('version') || '').trim() || null, released_on: fd.get('released_on') || null,
      requirements: lines(fd.get('requirements')), release_notes: String(fd.get('release_notes') || '').trim(),
      // Older copies of the site read these two.
      download_url: savedDownloads[0]?.url || null, download_path: savedDownloads[0]?.path || null,
      published: fd.get('published') === 'on', accent: 'violet', glyph: '✳', updated_at: new Date().toISOString(),
    };
    const { error } = await client.from('projects').upsert(row, { onConflict: 'id' });
    if (error) throw error;

    // Tidy up files that were replaced or removed. If this fails the project is still saved.
    const keep = new Set([row.artwork_path, ...savedShots.map(s => s.path), ...savedDownloads.map(d => d.path)].filter(Boolean));
    const stale = [...new Set(removedPaths)].filter(p => p && !keep.has(p));
    if (stale.length) await client.storage.from('project-files').remove(stale).catch(() => {});

    resetForm(false);
    say(msg, `${name} saved.`, 'success');
    const view = $('#view-page'); view.href = `project.html?id=${encodeURIComponent(id)}`; view.hidden = false;
    await loadAdminProjects();
  } catch (error) {
    const missingColumn = error?.code === 'PGRST204' || /schema cache|column .* does not exist/i.test(error?.message || '');
    say(msg, missingColumn ? NEEDS_UPDATE : (error.message || 'Could not save this project.'), 'error');
  } finally { button.disabled = false; }
}

// ── Project list ──
async function loadAdminProjects() {
  const list = $('#admin-projects'); list.innerHTML = '<p>Loading projects…</p>';
  const { data, error } = await client.from('projects').select('*').order('updated_at', { ascending: false });
  if (error) { list.innerHTML = `<p class="form-message error">${esc(error.message)}</p>`; return; }
  if (!data?.length) { list.innerHTML = '<p>No projects yet. Add your first project using the form.</p>'; return; }
  list.innerHTML = data.map(p => {
    const nd = (p.downloads || []).length, ns = (p.screenshots || []).length;
    const extras = [nd && `${nd} download${nd === 1 ? '' : 's'}`, ns && `${ns} screenshot${ns === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
    return `<article class="admin-project-row"><div class="admin-project-placeholder">${p.artwork_url ? `<img src="${esc(p.artwork_url)}" alt="">` : '✳'}</div><div class="admin-project-info"><b>${esc(p.name)}</b><small>${esc(p.phase)} · ${p.published ? 'Published' : 'Draft'}${extras ? ` · ${extras}` : ''}</small></div><div class="row-actions"><a href="project.html?id=${encodeURIComponent(p.id)}" target="_blank">View</a><button type="button" data-edit="${esc(p.id)}">Edit</button><button type="button" class="delete" data-delete="${esc(p.id)}">Delete</button></div></article>`;
  }).join('');
  list.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => editProject(data.find(p => p.id === button.dataset.edit))));
  list.querySelectorAll('[data-delete]').forEach(button => button.addEventListener('click', () => deleteProject(data.find(p => p.id === button.dataset.delete))));
}

function editProject(p) {
  if (!p) return; resetForm(); const form = $('#project-form');
  const values = {
    id: p.id, name: p.name, category: p.category, phase: p.phase, summary: p.summary, description: p.description,
    features: (p.features || []).join('\n'), platforms: (p.platforms || []).join(', '), type: p.type, projectUrl: p.project_url || '',
    version: p.version || '', released_on: p.released_on || '', requirements: (p.requirements || []).join('\n'), release_notes: p.release_notes || '',
  };
  for (const key of STORE_KEYS) values[`store_${key}`] = p.store_links?.[key] || '';
  for (const [key, value] of Object.entries(values)) if (form.elements[key]) form.elements[key].value = value ?? '';
  form.elements.published.checked = p.published;
  form.dataset.artworkUrl = p.artwork_url || ''; form.dataset.artworkPath = p.artwork_path || '';
  shots = (p.screenshots || []).filter(s => s?.url).map(s => ({ url: s.url, path: s.path || null }));
  const saved = (p.downloads || []).filter(d => d?.url);
  if (!saved.length && p.download_url) saved.push({ platform: 'other', label: 'Download', url: p.download_url, path: p.download_path });
  downloads = saved.map(d => ({ ...d, platform: PLATFORMS[d.platform] ? d.platform : 'other', mode: d.path ? 'file' : 'link' }));
  renderShots(); renderDownloads();
  $('#form-title').textContent = `Edit ${p.name}`; $('#cancel-edit').hidden = false;
  const view = $('#view-page'); view.href = `project.html?id=${encodeURIComponent(p.id)}`; view.hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function resetForm(clearMessage = true) {
  const form = $('#project-form'); form.reset(); form.elements.id.value = ''; delete form.dataset.artworkUrl; delete form.dataset.artworkPath;
  shots.forEach(s => s.preview && URL.revokeObjectURL(s.preview));
  shots = []; downloads = []; removedPaths = [];
  renderShots(); renderDownloads();
  $('#form-title').textContent = 'Add a project'; $('#cancel-edit').hidden = true; $('#view-page').hidden = true;
  if (clearMessage) say($('#save-message'), '');
}
async function deleteProject(p) {
  if (!p || !confirm(`Delete “${p.name}” from the project library? Its uploaded pictures and files are deleted too. This can't be undone.`)) return;
  const paths = [...new Set([p.artwork_path, p.download_path, ...(p.screenshots || []).map(s => s?.path), ...(p.downloads || []).map(d => d?.path)].filter(Boolean))];
  if (paths.length) { const { error } = await client.storage.from('project-files').remove(paths); if (error) { alert(`Could not remove its uploaded files: ${error.message}`); return; } }
  const { error } = await client.from('projects').delete().eq('id', p.id);
  if (error) alert(error.message); else await loadAdminProjects();
}

// ── Messages from the contact page ──
const TOPICS = { general: 'General question', support: 'Help with a product', bug: "Something isn't working", business: 'Business or partnership', press: 'Press' };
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

renderShots(); renderDownloads();
start().catch(error => { setupNotice.hidden = false; console.error(error); });
