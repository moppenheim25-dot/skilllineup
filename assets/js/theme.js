// Classic blocking script in <head>: sets the theme before first paint.
(function () {
  "use strict";
  var KEY = "skilllineup.theme";
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function saved() {
    try {
      var value = window.localStorage.getItem(KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch (error) {
      return null; // storage blocked: follow the system
    }
  }

  var chosen = saved();
  var current = "light";

  function labelButtons() {
    var label = current === "dark" ? "Light mode" : "Dark mode"; // what a press gives you
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].hidden = false;
      buttons[i].textContent = label;
    }
  }

  function apply() {
    current = chosen || (media && media.matches ? "dark" : "light");
    root.setAttribute("data-theme", current);
    root.style.colorScheme = current;
    labelButtons();
  }

  function toggle(event) {
    var target = event.target;
    if (!target || !target.closest || !target.closest("[data-theme-toggle]")) return;
    chosen = current === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem(KEY, chosen);
    } catch (error) {
      // Not saved: the choice still holds on this page.
    }
    apply();
  }

  apply();
  document.addEventListener("click", toggle);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", labelButtons);
  if (media && media.addEventListener) media.addEventListener("change", apply);
  window.addEventListener("storage", function (event) {
    if (event.key !== KEY) return;
    chosen = saved();
    apply();
  });
})();
