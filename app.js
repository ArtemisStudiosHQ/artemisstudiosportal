import { esc, categoryKey, categoryName, phaseInfo, phaseMarkup, projectArt, loadLocal, loadOnline, projectHref } from './catalog.js?v=20261211w';

const grid = document.querySelector('#project-grid');
const count = document.querySelector('#project-count');
let projects = [];
let activeFilter = 'all';
let activePhaseFilter = 'all';

function renderProjects() {
  const visible = projects.filter(project => (activeFilter === 'all' || categoryKey(project.category) === activeFilter) && (activePhaseFilter === 'all' || project.phase === activePhaseFilter));
  count.textContent = visible.length === projects.length
    ? `${visible.length} ${visible.length === 1 ? 'project' : 'projects'}`
    : `Showing ${visible.length} of ${projects.length}`;
  grid.innerHTML = visible.length ? visible.map(project => {
    const phase = phaseInfo[project.phase] ? project.phase : 'new';
    const stores = project.stores || {};
    const action = stores.delivery === 'link'
      ? (stores.web_app || project.projectUrl ? 'Details and link' : 'Read more')
      : project.downloads.length || ['app_store', 'google_play', 'mac_app_store', 'microsoft_store', 'web_app'].some(k => stores[k]) ? 'Details and downloads' : 'Read more';
    return `<article class="project-card"><a class="project-open" href="${projectHref(project)}"><div class="project-visual">${projectArt(project)}<span class="project-status">${phaseMarkup(phase)}</span></div><div class="project-body"><span class="project-type">${esc(project.type || 'Digital product')}</span><h3>${esc(project.name)}</h3><p class="project-summary">${esc(project.summary)}</p><span class="project-action">${esc(action)}</span></div></a></article>`;
  }).join('') : `<div class="empty-projects"><h3>Nothing in this part of the sky yet.</h3><p>Try another collection or phase, or check back soon.</p></div>`;
}

// One filter button per collection that has at least one project, in the order collections first appear.
const filterRow = document.querySelector('.filter-row');
function renderFilters() {
  const seen = new Map();
  for (const project of projects) {
    const key = categoryKey(project.category);
    if (key && !seen.has(key)) seen.set(key, categoryName(project.category));
  }
  if (activeFilter !== 'all' && !seen.has(activeFilter)) activeFilter = 'all';
  filterRow.innerHTML = [['all', 'Everything'], ...seen].map(([key, name]) =>
    `<button type="button" class="filter-chip${key === activeFilter ? ' active' : ''}" data-filter="${esc(key)}" aria-pressed="${key === activeFilter}">${esc(name)}</button>`).join('');
}
filterRow.addEventListener('click', event => {
  const button = event.target.closest('.filter-chip'); if (!button) return;
  activeFilter = button.dataset.filter;
  renderFilters();
  renderProjects();
});

async function loadProjects() {
  // Show the local catalogue straight away, then swap in the online one if it's reachable,
  // so nobody waits on "Loading projects…" while Supabase's library downloads.
  const local = await loadLocal();
  if (local.length && !projects.length) { projects = local; renderFilters(); renderProjects(); }
  const online = await loadOnline();
  if (online) { projects = online; renderFilters(); renderProjects(); return; }
  if (projects.length) return;
  count.textContent = '';
  grid.innerHTML = '<div class="empty-projects"><h3>The project list didn\'t load.</h3><p>Refresh the page to try again.</p></div>';
}
loadProjects();

document.querySelectorAll('.phase-filter').forEach(button => button.addEventListener('click', () => {
  activePhaseFilter = activePhaseFilter === button.dataset.phaseFilter ? 'all' : button.dataset.phaseFilter;
  document.querySelectorAll('.phase-filter').forEach(option => {
    const selected = option.dataset.phaseFilter === activePhaseFilter;
    option.classList.toggle('active', selected);
    option.setAttribute('aria-pressed', String(selected));
  });
  renderProjects();
}));

document.querySelector('#year').textContent = new Date().getFullYear();

const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('#main-nav');
toggle.addEventListener('click', () => {
  const open = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', String(!open));
  nav.classList.toggle('open', !open);
});
nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  nav.classList.remove('open');
  toggle.setAttribute('aria-expanded', 'false');
}));

