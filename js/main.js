/* ============================================================
   WAFFLEMAN — General UI (icons, reveal, menu nav, image fallback)
   ============================================================ */
(function () {
  "use strict";

  /* Warm placeholder if an Unsplash image ever fails to load */
  const FALLBACK_IMG =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2b84b"/><stop offset="1" stop-color="#c8862a"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><g stroke="#fff8ec" stroke-opacity=".35" stroke-width="14"><path d="M200 0v600M400 0v600M600 0v600M0 150h800M0 300h800M0 450h800"/></g><text x="400" y="315" font-family="Georgia,serif" font-size="56" fill="#fff8ec" text-anchor="middle">Waffleman</text></svg>`
    );

  function useFallback(img) {
    if (img.dataset.fallback) return;
    img.dataset.fallback = "1";
    img.src = FALLBACK_IMG;
  }
  window.addEventListener("error", (e) => { if (e.target && e.target.tagName === "IMG") useFallback(e.target); }, true);
  document.querySelectorAll("img").forEach((img) => { if (img.complete && img.naturalWidth === 0 && img.src) useFallback(img); });

  /* Icons */
  if (window.lucide) window.lucide.createIcons();

  /* Reveal on scroll */
  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-visible"); io.unobserve(en.target); } }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  /* Menu page: highlight category chip for the section in view */
  const chips = document.querySelectorAll(".menu-nav .chip");
  if (chips.length && "IntersectionObserver" in window) {
    const map = new Map();
    chips.forEach((c) => { const s = document.querySelector(c.getAttribute("href")); if (s) map.set(s, c); });
    const spy = new IntersectionObserver(
      (entries) => entries.forEach((en) => {
        if (!en.isIntersecting) return;
        chips.forEach((c) => c.classList.remove("is-active"));
        const chip = map.get(en.target);
        chip.classList.add("is-active");
        chip.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
      }),
      { rootMargin: "-45% 0px -50% 0px" }
    );
    map.forEach((_, section) => spy.observe(section));
  }

  /* Contact page: highlight today's opening hours */
  const today = new Date().getDay(); // 0 = Sunday
  document.querySelectorAll("[data-day]").forEach((row) => {
    if (Number(row.dataset.day) === today) row.classList.add("is-today");
  });
})();
