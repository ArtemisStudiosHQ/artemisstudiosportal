// Points the portal's links at the public website (portal-config.js), since the two are hosted apart.
// "Back to website" and each project's "View page" link go to the site; with no address set they hide
// (the logo simply stops being a link).
import { SITE_URL } from './portal-config.js';

const base = String(SITE_URL || '').trim().replace(/\/+$/, '');

const fix = link => {
  const href = link.getAttribute('href');
  if (link.hasAttribute('data-site-link')) {
    link.removeAttribute('data-site-link');
    if (base) link.href = `${base}/`;
    else if (link.classList.contains('brand')) link.removeAttribute('href');
    else link.style.display = 'none';
  } else if (href && href.startsWith('project.html')) {
    if (base) link.href = `${base}/${href}`;
    else link.style.display = 'none';
  }
};
const scan = root => root.querySelectorAll?.('a[href]').forEach(fix);

scan(document);
new MutationObserver(records => records.forEach(r => {
  if (r.type === 'attributes') { if (r.target.matches?.('a[href]')) fix(r.target); return; }
  r.addedNodes.forEach(node => { if (node.nodeType === 1) { if (node.matches('a[href]')) fix(node); scan(node); } });
})).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
