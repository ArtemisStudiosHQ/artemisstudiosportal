// Shared by the home page, project pages and the contact page:
// loading the catalogue, the moon-phase badges, and the planet artwork.

export const esc = (value = '') => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const phaseInfo = {
  new: { name: 'New moon', label: 'Concept', description: 'An idea taking shape.' },
  crescent: { name: 'Crescent', label: 'In development', description: 'Actively being built.' },
  gibbous: { name: 'Gibbous', label: 'Beta', description: 'Ready for early use and feedback.' },
  full: { name: 'Full moon', label: 'Released', description: 'Available to everyone.' },
};

export const phaseMarkup = phase => {
  const safePhase = phaseInfo[phase] ? phase : 'new';
  const symbol = safePhase === 'crescent'
    ? '<circle cx="12" cy="12" r="9" /><circle class="moon-shadow" cx="16" cy="12" r="8" />'
    : safePhase === 'gibbous'
      ? '<circle cx="12" cy="12" r="9" /><ellipse class="moon-shadow" cx="5.5" cy="12" rx="2.7" ry="8.5" />'
      : '<circle cx="12" cy="12" r="9" />';
  const info = phaseInfo[safePhase];
  return `<span class="phase-badge phase-${safePhase}" title="${esc(info.name)}: ${esc(info.label)}"><svg class="moon-symbol" viewBox="0 0 24 24" aria-hidden="true">${symbol}</svg><span>${esc(info.label)}</span></span>`;
};

// Every project is drawn as a planet. An uploaded picture becomes the small icon at its centre.
export const projectArt = project => {
  // The portal saves every project as "violet", so spread the hues by id to keep the planets distinct.
  // Gold is the full-moon colour, so only released projects may wear it.
  const hues = project.phase === 'full' ? ['violet', 'rose', 'gold', 'teal'] : ['violet', 'rose', 'teal'];
  const accent = project.accent && project.accent !== 'violet' && hues.includes(project.accent)
    ? project.accent
    : hues[[...String(project.id || project.name || '')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % hues.length];
  const glyph = project.glyph && project.glyph !== '✳' ? project.glyph : (project.name || 'A').trim().charAt(0);
  const body = project.artwork
    ? `<img class="planet-icon" src="${esc(project.artwork)}" alt="" loading="lazy">`
    : project.id === 'artemis-pos'
      ? '<img class="planet-icon" src="assets/artemis-pos-icon.webp" alt="">'
      : `<span class="planet-glyph">${esc(glyph)}</span>`;
  return `<div class="product-art planet-art accent-${accent}" aria-hidden="true"><span class="planet-orbit orbit-one"><i></i></span><span class="planet-orbit orbit-two"><i></i></span><span class="planet">${body}</span></div>`;
};

// Platforms a download can be for. "os" groups them for picking the right file for a visitor.
export const PLATFORMS = {
  'mac-arm': { os: 'mac', arch: 'arm', label: 'Mac with Apple silicon', short: 'Apple silicon (M1 and later)' },
  'mac-intel': { os: 'mac', arch: 'x86', label: 'Mac with Intel', short: 'Intel processor' },
  'mac-universal': { os: 'mac', label: 'Mac', short: 'Apple silicon and Intel' },
  'windows-x64': { os: 'windows', arch: 'x86', label: 'Windows', short: '64-bit' },
  'windows-arm': { os: 'windows', arch: 'arm', label: 'Windows on Arm', short: 'Arm64' },
  'linux-appimage': { os: 'linux', label: 'Linux', short: 'AppImage, most distributions' },
  'linux-deb': { os: 'linux', label: 'Linux (.deb)', short: 'Ubuntu, Debian, Mint' },
  'linux-rpm': { os: 'linux', label: 'Linux (.rpm)', short: 'Fedora, openSUSE' },
  'android-apk': { os: 'android', label: 'Android', short: 'APK file' },
  'ios': { os: 'ios', label: 'iPhone and iPad', short: 'iOS' },
  'web': { os: 'web', label: 'Web', short: 'Runs in the browser' },
  'other': { os: 'other', label: 'Download', short: '' },
};

export const OS_NAMES = { mac: 'Mac', windows: 'Windows', linux: 'Linux', android: 'Android', ios: 'iPhone and iPad', web: 'Web', other: 'Other' };

export const STORES = {
  app_store: { label: 'App Store', lead: 'Download on the', os: 'ios' },
  mac_app_store: { label: 'Mac App Store', lead: 'Download on the', os: 'mac' },
  google_play: { label: 'Google Play', lead: 'Get it on', os: 'android' },
  microsoft_store: { label: 'Microsoft Store', lead: 'Get it from', os: 'windows' },
  web_app: { label: 'Open the web app', lead: 'Use it in your browser', os: 'web' },
};

export const formatBytes = bytes => {
  const n = Number(bytes);
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

const list = value => (Array.isArray(value) ? value : []);

// One shape for rows from Supabase and entries in projects.json.
export const normalize = row => {
  const downloads = list(row.downloads).filter(d => d && d.url);
  const legacy = row.download_url || row.downloadUrl;
  if (!downloads.length && legacy) downloads.push({ platform: 'other', label: 'Download', url: legacy });
  return {
    id: row.id, name: row.name, category: row.category, type: row.type, phase: row.phase,
    summary: row.summary || '', description: row.description || '',
    features: list(row.features), platforms: list(row.platforms),
    artwork: row.artwork_url || row.artwork || '', projectUrl: row.project_url || row.projectUrl || '',
    accent: row.accent || 'violet', glyph: row.glyph || '✳',
    screenshots: list(row.screenshots).filter(s => s && s.url),
    downloads,
    stores: row.store_links || row.stores || {},
    version: row.version || '', releasedOn: row.released_on || row.releasedOn || '',
    requirements: list(row.requirements), releaseNotes: row.release_notes || row.releaseNotes || '',
    createdAt: row.created_at || '',
  };
};

let supabasePromise;
export const getClient = () => {
  supabasePromise ||= (async () => {
    const config = await import('./supabase-config.js');
    if (!config.SUPABASE_URL || !config.SUPABASE_PUBLISHABLE_KEY) return null;
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.45.4');
    return createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  })().catch(() => null);
  return supabasePromise;
};

export const loadLocal = async () => {
  try {
    const data = await fetch('projects.json').then(r => (r.ok ? r.json() : []));
    return Array.isArray(data) ? data.map(normalize) : [];
  } catch { return []; }
};

// The online catalogue, or null when it can't be reached (callers fall back to projects.json).
export const loadOnline = async () => {
  try {
    const client = await getClient();
    if (!client) return null;
    const { data, error } = await client.from('projects').select('*').eq('published', true).order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(normalize);
  } catch (error) {
    console.warn('Using the local project catalog because the online catalog could not be reached.', error);
    return null;
  }
};

export const projectHref = project => `project.html?id=${encodeURIComponent(project.id)}`;
