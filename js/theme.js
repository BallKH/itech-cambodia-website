/* iTech Cambodia — light / dark theme
   Loaded (blocking, tiny) in <head> so the saved or system theme is applied
   before the first paint — no flash of the wrong theme. The choice is kept
   per browser; with no saved choice it follows the operating system. */
(function () {
  var KEY = "itech-theme";
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function apply(theme) {
    root.setAttribute("data-theme", theme);
    var btns = document.querySelectorAll(".theme-toggle");
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
      btns[i].setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    }
  }
  var initial = saved();
  apply(initial === "dark" || initial === "light" ? initial : media && media.matches ? "dark" : "light");

  // Follow OS changes only while the visitor hasn't picked a theme themselves.
  if (media && media.addEventListener) {
    media.addEventListener("change", function (e) {
      if (!saved()) apply(e.matches ? "dark" : "light");
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    apply(root.getAttribute("data-theme"));
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest(".theme-toggle");
      if (!btn) return;
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.classList.add("theme-switching");
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (err) { /* private mode: still switches */ }
      setTimeout(function () { root.classList.remove("theme-switching"); }, 450);
    });
  });
})();
