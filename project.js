import { esc, categoryName, faqMarkup, videoCard, wireVideos, guideHref, GUIDE_KINDS, phaseInfo, phaseMarkup, projectArt, PLATFORMS, OS_NAMES, STORES, formatBytes, loadLocal, loadOnline } from './catalog.js?v=20261211w';
import { GATEWAY_URL } from './site-config.js';

// How people get a project, chosen in the Studio Portal: "download" (files) or "link" (a web app or site).
// Stored inside store_links so no database change is needed; the link is the Web app address, or the project website.
const isLink = p => p.stores?.delivery === 'link';
const linkOf = p => [p.stores?.web_app, p.projectUrl].find(u => /^https?:\/\//.test(String(u || ''))) || '';

const root = document.querySelector('#project-root');
const id = new URLSearchParams(location.search).get('id') || '';

// ── Icons (simple line drawings, one per kind of system) ──
const ICONS = {
  mac: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
  windows: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M12 4.5v15M3.5 12h17"/></svg>',
  linux: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="1.5"/><path d="M7 10l3 2.5L7 15M12.5 15H17"/></svg>',
  android: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
  ios: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 5h3"/></svg>',
  web: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/></svg>',
  other: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
};
const STORE_ICONS = {
  app_store: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M9.2 16.5 12 7.5l2.8 9M8 13.5h8"/></svg>',
  mac_app_store: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M9.2 16.5 12 7.5l2.8 9M8 13.5h8"/></svg>',
  google_play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.8v16.4a.8.8 0 0 0 1.2.7l13.6-8.2a.8.8 0 0 0 0-1.4L7.2 3.1A.8.8 0 0 0 6 3.8z"/></svg>',
  microsoft_store: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16l-1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  web_app: ICONS.web,
};

// ── Which system is this visitor on? ──
async function detectVisitor() {
  const ua = navigator.userAgent || '';
  const uad = navigator.userAgentData;
  const plat = String(uad?.platform || navigator.platform || '').toLowerCase();
  let os = '';
  if (/android/i.test(ua)) os = 'android';
  else if (/iphone|ipad|ipod/i.test(ua) || (/mac/.test(plat) && navigator.maxTouchPoints > 1)) os = 'ios';
  else if (/mac/.test(plat) || /Macintosh/.test(ua)) os = 'mac';
  else if (/win/.test(plat) || /Windows/.test(ua)) os = 'windows';
  else if (/linux|x11|cros/.test(plat) || /Linux|X11|CrOS/.test(ua)) os = 'linux';
  let arch = '';
  try {
    if (uad?.getHighEntropyValues) {
      const v = await uad.getHighEntropyValues(['architecture']);
      arch = v.architecture === 'arm' ? 'arm' : v.architecture === 'x86' ? 'x86' : '';
    }
  } catch {}
  if (!arch && (os === 'mac' || os === 'windows')) {
    // The graphics chip gives it away in some browsers. Safari hides it, so this can stay unknown.
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      if (/Apple M\d/i.test(renderer)) arch = 'arm';
      else if (/Intel|AMD|Radeon|NVIDIA|GeForce/i.test(renderer)) arch = 'x86';
    } catch {}
  }
  return { os, arch };
}

const platformOf = d => PLATFORMS[d.platform] || PLATFORMS.other;
const PREFERENCE = {
  mac: { arm: ['mac-arm', 'mac-universal', 'mac-intel'], x86: ['mac-intel', 'mac-universal', 'mac-arm'], '': ['mac-universal', 'mac-arm', 'mac-intel'] },
  windows: { arm: ['windows-arm', 'windows-x64'], x86: ['windows-x64', 'windows-arm'], '': ['windows-x64', 'windows-arm'] },
  linux: { '': ['linux-appimage', 'linux-deb', 'linux-rpm'] },
  android: { '': ['android-apk'] },
  ios: { '': ['ios'] },
};
function bestFor(downloads, visitor) {
  const prefs = PREFERENCE[visitor.os];
  if (!prefs) return null;
  const order = prefs[visitor.arch] || prefs[''];
  for (const key of order) { const hit = downloads.find(d => d.platform === key); if (hit) return hit; }
  return downloads.find(d => platformOf(d).os === visitor.os) || null;
}

// Supabase serves files inline unless asked to send them as a download.
const fileHref = d => {
  try {
    const url = new URL(d.url, location.href);
    if (url.pathname.includes('/storage/v1/object/public/') && !url.searchParams.has('download')) url.searchParams.set('download', d.file_name || '');
    return url.href;
  } catch { return d.url; }
};
const rowLabel = d => d.label && d.label !== 'Download' ? d.label : platformOf(d).label;
const rowMeta = (d, version) => [platformOf(d).short, d.file_name, formatBytes(d.size), version ? `Version ${version}` : ''].filter(Boolean).join(', ');
const storeBadge = (key, url) => `<a class="store-badge" href="${esc(url)}" target="_blank" rel="noopener">${STORE_ICONS[key] || ''}<span><small>${esc(STORES[key].lead)}</small><b>${esc(STORES[key].label)}</b></span></a>`;
const formatDate = value => {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(+date) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
};

// Feature lines that end with a colon start a new group.
function featureGroups(lines) {
  const groups = [];
  let current = { title: '', items: [] };
  for (const raw of lines) {
    const line = String(raw).trim();
    if (!line) continue;
    if (/:$/.test(line) && line.length < 60) {
      if (current.title || current.items.length) groups.push(current);
      current = { title: line.replace(/:$/, ''), items: [] };
    } else current.items.push(line.replace(/^[-•*]\s*/, ''));
  }
  if (current.title || current.items.length) groups.push(current);
  return groups.filter(g => g.items.length);
}
const paragraphs = text => String(text || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
function notesMarkup(text) {
  // Lines starting with "-" or "•" become a list; everything else stays a paragraph.
  const out = []; let items = [];
  const flush = () => { if (items.length) { out.push(`<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`); items = []; } };
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (/^[-•*]\s+/.test(t)) items.push(t.replace(/^[-•*]\s+/, ''));
    else { flush(); out.push(`<p>${esc(t)}</p>`); }
  }
  flush();
  return out.join('');
}

function getPanel(p, visitor) {
  if (isLink(p)) return linkPanel(p);
  const stores = Object.entries(p.stores || {}).filter(([key, url]) => url && STORES[key]);
  const best = bestFor(p.downloads, visitor);
  const yourStore = stores.find(([key]) => STORES[key].os === visitor.os && key !== 'web_app');
  const parts = [];
  const phone = visitor.os === 'ios' || visitor.os === 'android';

  if (phone && yourStore) parts.push(storeBadge(...yourStore).replace('store-badge', 'store-badge store-badge-main'));
  if (best && !(phone && yourStore)) {
    const osName = OS_NAMES[platformOf(best).os];
    const sub = [platformOf(best).os === 'mac' || platformOf(best).os === 'windows' ? platformOf(best).short : '', formatBytes(best.size), p.version ? `Version ${p.version}` : ''].filter(Boolean).join(' · ');
    parts.push(`<a class="button button-primary button-get" href="${esc(fileHref(best))}" download>Download for ${esc(osName)}${sub ? `<small>${esc(sub)}</small>` : ''}</a>`);
    const siblings = p.downloads.filter(d => d !== best && platformOf(d).os === platformOf(best).os);
    if (siblings.length) parts.push(`<p class="p-get-note">Not the right one? ${siblings.map(d => `<a href="${esc(fileHref(d))}" download>${esc(platformOf(d).short || rowLabel(d))}</a>`).join(', ')}</p>`);
  } else if (!best && p.downloads.length) {
    const forOs = visitor.os ? ` for ${OS_NAMES[visitor.os] || 'your device'}` : '';
    parts.push(`<a class="button button-primary" href="#downloads">See downloads</a>`);
    if (!(phone && yourStore)) parts.push(`<p class="p-get-note">There isn't a version${esc(forOs)} yet. Pick another system below.</p>`);
  } else if (!best && !stores.length) {
    const phase = phaseInfo[p.phase] ? p.phase : 'new';
    parts.push(`<span class="button button-disabled" aria-disabled="true">${phase === 'full' ? 'Download coming soon' : 'Not available to download yet'}</span>`);
    parts.push(`<p class="p-get-note">${esc(phaseInfo[phase].name)}: ${esc(phaseInfo[phase].description)} ${phase === 'full' ? '' : 'Downloads will appear here when it is ready to try.'}</p>`);
  }
  if (p.id === 'artemis-pos') parts.push('<div class="p-get-gateway" data-gateway-block><a class="button button-quiet" href="/gateway/"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10.5h18M7 15h3"/></svg>Open Payment Gateway</a></div>');
  const otherStores = stores.filter(s => s !== yourStore || !phone);
  if (otherStores.length) parts.push(`<div class="p-get-stores">${otherStores.map(([k, u]) => storeBadge(k, u)).join('')}</div>`);
  const links = [];
  if (p.downloads.length > 1) links.push('<a href="#downloads">All downloads</a>');
  if (p.releaseNotes) links.push('<a href="#whats-new">What\'s new</a>');
  if (p.projectUrl) links.push(`<a href="${esc(p.projectUrl)}" target="_blank" rel="noopener">Project website</a>`);
  if (links.length) parts.push(`<div class="p-get-links">${links.join('')}</div>`);
  return `<div class="p-get">${parts.join('')}</div>`;
}

function linkPanel(p) {
  const link = linkOf(p), parts = [];
  const stores = Object.entries(p.stores || {}).filter(([key, url]) => url && STORES[key] && key !== 'web_app');
  if (link) {
    parts.push(`<a class="button button-primary button-get" href="${esc(link)}" target="_blank" rel="noopener" data-stat="link">Open ${esc(p.name)}<small>Runs in your browser, nothing to install</small></a>`);
  } else {
    const phase = phaseInfo[p.phase] ? p.phase : 'new';
    parts.push(`<span class="button button-disabled" aria-disabled="true">No link available yet</span>`);
    parts.push(`<p class="p-get-note">${esc(phaseInfo[phase].name)}: ${esc(phaseInfo[phase].description)} The link will appear here when it is ready to try.</p>`);
  }
  if (stores.length) parts.push(`<div class="p-get-stores">${stores.map(([k, u]) => storeBadge(k, u)).join('')}</div>`);
  const links = [];
  if (p.releaseNotes) links.push('<a href="#whats-new">What\'s new</a>');
  if (p.projectUrl && p.projectUrl !== link) links.push(`<a href="${esc(p.projectUrl)}" target="_blank" rel="noopener">Project website</a>`);
  if (links.length) parts.push(`<div class="p-get-links">${links.join('')}</div>`);
  return `<div class="p-get">${parts.join('')}</div>`;
}

function downloadsSection(p, visitor) {
  if (isLink(p)) return '';
  const stores = Object.entries(p.stores || {}).filter(([key, url]) => url && STORES[key]);
  if (!p.downloads.length && !stores.length) return '';
  const best = bestFor(p.downloads, visitor);
  const order = ['mac', 'windows', 'linux', 'android', 'ios', 'web', 'other'];
  const groups = order.map(os => ({ os, rows: p.downloads.filter(d => platformOf(d).os === os) })).filter(g => g.rows.length);
  const groupMarkup = groups.map(g => `<div class="dl-group"><div class="dl-os">${ICONS[g.os]}${esc(OS_NAMES[g.os])}</div><div class="dl-rows">${g.rows.map(d => `
    <div class="dl-row${d === best ? ' is-yours' : ''}">
      <div class="dl-info"><b>${esc(rowLabel(d))}</b><small>${esc(rowMeta(d, p.version))}</small></div>
      ${d === best ? '<span class="dl-yours">For this device</span>' : ''}
      <a class="button ${d === best ? 'button-primary' : 'button-quiet'}" href="${esc(fileHref(d))}" download>Download</a>
    </div>`).join('')}</div></div>`).join('');
  const storeMarkup = stores.length ? `<div class="dl-group"><div class="dl-os">${STORE_ICONS.microsoft_store}App stores</div><div class="dl-stores">${stores.map(([k, u]) => storeBadge(k, u)).join('')}</div></div>` : '';
  return `<section id="downloads" class="page-section"><h2 class="page-h">Downloads</h2><div class="dl-groups">${groupMarkup}${storeMarkup}</div></section>`;
}

function render(p, visitor) {
  const phase = phaseInfo[p.phase] ? p.phase : 'new';
  document.title = `${p.name} — Artemis Studios`;
  document.querySelector('meta[name="description"]')?.setAttribute('content', p.summary || `${p.name} from Artemis Studios.`);
  const help = document.querySelector('#help-link');
  if (help) help.href = `contact.html?project=${encodeURIComponent(p.id)}&topic=support`;
  const helpLine = document.querySelector('#help-line');
  if (helpLine) helpLine.textContent = `Questions about ${p.name}, or something not working the way it should? Send us a message.`;

  const groups = featureGroups(p.features);
  const titled = groups.some(g => g.title);
  const about = paragraphs(p.description);
  const facts = [
    p.version && ['Version', esc(p.version)],
    p.releasedOn && ['Released', esc(formatDate(p.releasedOn))],
    ['Stage', `${esc(phaseInfo[phase].name)}, ${esc(phaseInfo[phase].label.toLowerCase())}`],
    categoryName(p.category) && ['Collection', esc(categoryName(p.category))],
    p.platforms.length && ['Works on', `<div class="chip-row">${p.platforms.map(x => `<span>${esc(x)}</span>`).join('')}</div>`],
    p.requirements.length && ['Requirements', `<ul class="fact-list">${p.requirements.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`],
  ].filter(Boolean);

  root.className = '';
  root.innerHTML = `
    <section class="p-hero" aria-labelledby="p-title">
      <div class="p-sky">${projectArt(p)}</div>
      <div class="p-head">
        <div>
          <div class="p-meta">${phaseMarkup(phase)}<span>${esc(p.type || 'Digital product')}</span></div>
          <h1 id="p-title" class="page-title">${esc(p.name)}</h1>
          ${p.summary ? `<p class="p-summary">${esc(p.summary)}</p>` : ''}
        </div>
        ${getPanel(p, visitor)}
      </div>
    </section>
    ${demoMarkup(p)}
    ${galleryMarkup(p)}
    ${videosMarkup(p)}
    ${helpMarkup(p)}
    ${about.length || groups.length || facts.length ? `<div class="p-body page-section">
      <div>
        ${about.length ? `<section aria-labelledby="about-title"><h2 id="about-title" class="page-h">About ${esc(p.name)}</h2><div class="p-about">${about.map(t => `<p>${esc(t)}</p>`).join('')}</div></section>` : ''}
        ${groups.length ? `<section class="${about.length ? 'page-section' : ''}" aria-labelledby="features-title"><h2 id="features-title" class="page-h">${titled ? 'Everything it does' : 'Features'}</h2><div class="p-features">${groups.map(g => `<div class="feature-group">${g.title ? `<h3>${esc(g.title)}</h3>` : ''}<ul>${g.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div></section>` : ''}
      </div>
      <dl class="p-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    </div>` : ''}
    ${downloadsSection(p, visitor)}
    ${p.releaseNotes ? `<section id="whats-new" class="page-section"><div class="p-notes"><div class="p-notes-head"><h2 class="page-h">What's new</h2>${p.version ? `<span>Version ${esc(p.version)}${p.releasedOn ? `, ${esc(formatDate(p.releasedOn))}` : ''}</span>` : ''}</div>${notesMarkup(p.releaseNotes)}</div></section>` : ''}
  `;
  setupViewer(p.screenshots.map((shot, i) => ({ url: shot.url, caption: shotCaption(shot, i, p.name) })));
  setupGallery();
  setupDemo();
  wireVideos(root);
  countVisit(p);
  if (location.hash.length > 1) document.querySelector(location.hash)?.scrollIntoView();
}

// ── Counts for the Studio Portal: page views, download clicks and link opens (gateway, src/stats.js) ──
// Nothing identifies the visitor. Skipped while testing on this computer.
let shown = null, viewSent = '';
const counting = () => GATEWAY_URL && !/^(localhost|127\.|\[::1\])/.test(location.hostname) && 'sendBeacon' in navigator;
function sendStat(project, kind, platform = '') {
  if (!counting()) return;
  try { navigator.sendBeacon(`${GATEWAY_URL}/api/stats/hit`, new Blob([JSON.stringify({ project, kind, platform })], { type: 'text/plain' })); } catch { /* counts are best effort */ }
}
function countVisit(p) {
  shown = p;
  if (viewSent !== p.id) { viewSent = p.id; sendStat(p.id, 'view'); }
}
root.addEventListener('click', event => {
  const a = event.target.closest('a'); if (!a || !shown) return;
  if (a.hasAttribute('download')) {
    const d = shown.downloads.find(item => fileHref(item) === a.getAttribute('href'));
    sendStat(shown.id, 'download', d ? String(d.platform || 'other') : 'other');
  } else if (a.dataset.stat === 'link' || (a.classList.contains('store-badge') && a.getAttribute('href') === shown.stores?.web_app)) {
    sendStat(shown.id, 'link');
  }
});

function renderMissing() {
  document.title = 'Project not found — Artemis Studios';
  root.className = '';
  root.innerHTML = `<section class="p-missing"><h1 class="page-title">We couldn't find that project.</h1><p>It may have moved, or it isn't public yet. Have a look at everything we're making instead.</p><a class="button button-primary" href="index.html#work">See all projects</a></section>`;
}

// ── Demo video: a short silent clip of the app, playing by itself ──
const quietMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function demoMarkup(p) {
  if (!p.demoVideo) return '';
  const poster = p.screenshots[0]?.url || '';
  const still = quietMotion();
  return `<section class="page-section demo" aria-labelledby="demo-title">
    <h2 id="demo-title" class="page-h">See it in action</h2>
    <div class="shot-frame demo-frame">
      <span class="shot-bar" aria-hidden="true"><i></i><i></i><i></i></span>
      <video class="demo-video" src="${esc(p.demoVideo)}"${poster ? ` poster="${esc(poster)}"` : ''} muted loop playsinline preload="metadata"${still ? ' controls' : ' autoplay'} aria-label="A short demo of ${esc(p.name)}, without sound"></video>
    </div>
  </section>`;
}
// Plays only while on screen (saves battery and data), and never by itself for people who asked for less motion.
function setupDemo() {
  const video = root.querySelector('.demo-video');
  if (!video || quietMotion()) return;
  // Show the player's controls only if the browser really refuses to autoplay, not when a play is just
  // interrupted by the pause below (that happens whenever the video starts off screen).
  video.play().catch(error => { if (error?.name === 'NotAllowedError') video.controls = true; });
  new IntersectionObserver(([entry]) => { if (entry.isIntersecting) video.play().catch(() => {}); else video.pause(); }, { threshold: .25 }).observe(video);
}

// ── Video tutorials (YouTube) ──
function videosMarkup(p) {
  if (!p.videos.length) return '';
  return `<section class="page-section videos" aria-labelledby="videos-title">
    <h2 id="videos-title" class="page-h">Video tutorials</h2>
    <div class="video-grid">${p.videos.map(v => `<figure class="video-item">${videoCard(v.url, v.title)}${v.title ? `<figcaption>${esc(v.title)}</figcaption>` : ''}</figure>`).join('')}</div>
  </section>`;
}

// ── Help: guides and questions ──
function helpMarkup(p) {
  if (!p.guides.length && !p.faqs.length) return '';
  const cards = p.guides.map(g => `<a class="guide-card" href="${guideHref(p, g)}">
      <span class="guide-kind">${esc(GUIDE_KINDS[g.kind] || 'Guide')}</span>
      <b>${esc(g.title)}</b>
      ${g.summary ? `<span class="guide-summary">${esc(g.summary)}</span>` : ''}
      <span class="guide-meta">${g.steps.length} step${g.steps.length === 1 ? '' : 's'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></span>
    </a>`).join('');
  return `<section id="help" class="page-section help" aria-labelledby="help-title">
    <h2 id="help-title" class="page-h">Help with ${esc(p.name)}</h2>
    ${p.guides.length ? `<div class="guide-grid">${cards}</div>` : ''}
    ${p.faqs.length ? `<div class="faq-block"><h3 class="faq-heading">Questions people ask</h3>${faqMarkup(p.faqs, 4)}</div>` : ''}
  </section>`;
}

// ── Screenshots gallery ──
// A caption for each screenshot: the one saved in the portal, or one made from a tidy file name such as
// "03-new-sale.png" → "New sale". Camera-style names (IMG_1234) get no caption.
function shotCaption(shot, i, name) {
  if (shot.caption) return String(shot.caption);
  const file = decodeURIComponent(String(shot.url).split('?')[0].split('/').pop() || '');
  const words = file.replace(/\.[a-z0-9]+$/i, '').replace(/^screenshot-\d+-/i, '').replace(/^\d+[-_ ]+/, '').replace(/[-_]+/g, ' ').trim();
  if (!/[a-z]{3}/i.test(words) || /^(img|image|screenshot|screen shot|dsc|photo|pxl)\b/i.test(words) || words.length > 60) return '';
  const ACRONYMS = { pos: 'POS', ai: 'AI', pdf: 'PDF', csv: 'CSV', sms: 'SMS', ui: 'UI', id: 'ID', vat: 'VAT', momo: 'MoMo', otp: 'OTP', pin: 'PIN', qr: 'QR' };
  const text = words.split(' ').map(w => ACRONYMS[w.toLowerCase()] || w).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
function galleryMarkup(p) {
  const n = p.screenshots.length;
  if (!n) return '';
  const cards = p.screenshots.map((shot, i) => {
    const caption = shotCaption(shot, i, p.name);
    const alt = caption ? `${p.name}: ${caption}` : `${p.name} screenshot ${i + 1}`;
    return `<figure class="shot-card${i === 0 ? ' is-active' : ''}" data-card="${i}">
      <button type="button" class="shot-frame" data-shot="${i}" aria-label="Open screenshot ${i + 1} of ${n}${caption ? `: ${esc(caption)}` : ''}">
        <span class="shot-bar" aria-hidden="true"><i></i><i></i><i></i></span>
        <img src="${esc(shot.url)}" alt="${esc(alt)}" loading="${i < 2 ? 'eager' : 'lazy'}" decoding="async"${i < 2 ? '' : ' fetchpriority="low"'}>
      </button>
      ${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}
    </figure>`;
  }).join('');
  return `<section class="page-section shots" aria-labelledby="shots-title" data-gallery>
    <div class="shots-head">
      <h2 id="shots-title" class="page-h">Screenshots</h2>
      ${n > 1 ? `<div class="shots-nav">
        <span class="shots-count" aria-live="polite"><b data-count>1</b><span aria-hidden="true"> / </span><span class="sr-only"> of </span>${n}</span>
        <button type="button" class="shots-arrow" data-step="-1" aria-label="Previous screenshot" disabled>${ARROW('M15 6l-6 6 6 6')}</button>
        <button type="button" class="shots-arrow" data-step="1" aria-label="Next screenshot">${ARROW('M9 6l6 6-6 6')}</button>
      </div>` : ''}
    </div>
    <div class="shot-track" data-lenis-prevent tabindex="0" role="region" aria-label="Screenshots. Scroll sideways to see more.">${cards}</div>
    ${n > 1 ? '<div class="shots-progress" aria-hidden="true"><span data-progress></span></div>' : ''}
  </section>`;
}

function setupGallery() {
  const gallery = root.querySelector('[data-gallery]');
  if (!gallery) return;
  const track = gallery.querySelector('.shot-track');
  const cards = [...track.querySelectorAll('.shot-card')];
  const count = gallery.querySelector('[data-count]');
  const progress = gallery.querySelector('[data-progress]');
  const [prev, next] = gallery.querySelectorAll('.shots-arrow');
  const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  let active = 0;

  // Each frame takes its picture's real shape, so phone screenshots get tall frames and desktop ones wide frames.
  cards.forEach(card => {
    const img = card.querySelector('img');
    const fit = () => {
      if (!img.naturalWidth) return;
      card.style.setProperty('--ar', `${img.naturalWidth} / ${img.naturalHeight}`);
      card.classList.toggle('is-tall', img.naturalHeight > img.naturalWidth);
      card.classList.add('is-loaded');
    };
    if (img.complete) fit(); else img.addEventListener('load', fit, { once: true });
  });

  const setActive = i => {
    if (i === active && count?.textContent === String(i + 1)) return;
    active = i;
    cards.forEach((card, j) => card.classList.toggle('is-active', j === i));
    if (count) count.textContent = String(i + 1);
    if (progress) progress.style.transform = `scaleX(${(i + 1) / cards.length})`;
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === cards.length - 1;
  };
  setActive(0);

  // The screenshot closest to the track's starting edge is the current one.
  let frame = 0;
  const measure = () => {
    frame = 0;
    const start = track.getBoundingClientRect().left + parseFloat(getComputedStyle(track).scrollPaddingLeft || 0);
    let best = 0, bestDistance = Infinity;
    cards.forEach((card, i) => {
      const distance = Math.abs(card.getBoundingClientRect().left - start);
      if (distance < bestDistance) { bestDistance = distance; best = i; }
    });
    if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) best = cards.length - 1;
    setActive(best);
  };
  track.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(measure); }, { passive: true });

  const go = i => {
    const target = cards[Math.max(0, Math.min(cards.length - 1, i))];
    const padding = parseFloat(getComputedStyle(track).scrollPaddingLeft || 0);
    track.scrollTo({ left: target.offsetLeft - track.offsetLeft - padding, behavior: smooth });
  };
  gallery.querySelectorAll('.shots-arrow').forEach(button => button.addEventListener('click', () => go(active + Number(button.dataset.step))));
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') { event.preventDefault(); go(active + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(active - 1); }
  });
}

// ── Screenshot viewer ──
const viewer = document.querySelector('#shot-viewer');
const viewerImage = document.querySelector('#viewer-image');
const viewerCount = document.querySelector('#viewer-count');
const viewerCaption = document.querySelector('#viewer-caption');
let shots = [], shotIndex = 0;
const showShot = i => {
  shotIndex = (i + shots.length) % shots.length;
  viewerImage.src = shots[shotIndex].url;
  viewerImage.alt = shots[shotIndex].caption || `Screenshot ${shotIndex + 1}`;
  viewerCount.textContent = `${shotIndex + 1} of ${shots.length}`;
  if (viewerCaption) { viewerCaption.textContent = shots[shotIndex].caption || ''; viewerCaption.hidden = !shots[shotIndex].caption; }
  viewer.querySelectorAll('[data-viewer="prev"], [data-viewer="next"]').forEach(b => { b.hidden = shots.length < 2; });
};
function setupViewer(list) {
  shots = list;
  root.querySelectorAll('[data-shot]').forEach(button => button.addEventListener('click', () => { showShot(Number(button.dataset.shot)); viewer.showModal(); }));
}
viewer.addEventListener('click', event => {
  const action = event.target.closest('[data-viewer]')?.dataset.viewer;
  if (action === 'prev') showShot(shotIndex - 1);
  else if (action === 'next') showShot(shotIndex + 1);
  else if (action === 'close' || event.target === viewer || event.target.tagName === 'FIGURE') viewer.close();
});
viewer.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') showShot(shotIndex - 1);
  if (event.key === 'ArrowRight') showShot(shotIndex + 1);
});

// ── Load ──
(async () => {
  const visitorPromise = detectVisitor();
  const local = (await loadLocal()).find(p => p.id === id);
  const visitor = await visitorPromise;
  if (local) render(local, visitor);
  const online = await loadOnline();
  const match = online?.find(p => p.id === id);
  if (match) render(match, visitor);
  else if (!local) renderMissing();
})();
