// Applies the saved theme before the page draws, so it never flashes the wrong colours,
// and runs the Original / Light switch in the header.
(function () {
  var KEY = "portal-theme", COLOR = { original: "#170b26", light: "#f6f1fc" };
  var root = document.documentElement;
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    if (!COLOR[t]) t = "original";
    root.dataset.theme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = COLOR[t];
    var buttons = document.querySelectorAll("[data-theme-set]");
    for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", String(buttons[i].dataset.themeSet === t));
  }
  apply(saved());
  document.addEventListener("DOMContentLoaded", function () { apply(root.dataset.theme); });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-theme-set]");
    if (!b) return;
    try { localStorage.setItem(KEY, b.dataset.themeSet); } catch (err) { /* private mode */ }
    apply(b.dataset.themeSet);
  });
})();
