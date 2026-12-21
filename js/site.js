/* ============================================================
   IconFlow V2 — comportements
   Partagé par toutes les pages : chaque bloc vérifie que ses
   éléments existent avant de s'activer.
   ============================================================ */
(function () {
  "use strict";
  var doc = document, root = doc.documentElement;
  var $ = function (s, c) { return (c || doc).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); };
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  root.classList.remove("no-js");
  root.classList.add("js");

  /* ---- Icônes (sprite SVG injecté une seule fois) ---- */
  var SPRITE =
    '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">' +
    '<symbol id="i-arrow" viewBox="0 0 24 24"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="8 7 17 7 17 16"/></symbol>' +
    '<symbol id="i-next" viewBox="0 0 24 24"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></symbol>' +
    '<symbol id="i-check" viewBox="0 0 24 24"><polyline points="5 12.5 10 17.5 19 7"/></symbol>' +
    '<symbol id="i-plus" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></symbol>' +
    '<symbol id="i-close" viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></symbol>' +
    '<symbol id="i-play" viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z"/></symbol>' +
    '<symbol id="i-zoom" viewBox="0 0 24 24"><polyline points="14 4 20 4 20 10"/><polyline points="10 20 4 20 4 14"/><line x1="20" y1="4" x2="13.5" y2="10.5"/><line x1="4" y1="20" x2="10.5" y2="13.5"/></symbol>' +
    '<symbol id="i-star" viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"/></symbol>' +
    '<symbol id="i-instagram" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="0.6"/></symbol>' +
    "</svg>";
  doc.body.insertAdjacentHTML("afterbegin", SPRITE);

  function icon(name, cls) {
    return '<svg class="icon' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }

  /* ---- Navigation : état scrollé, menu mobile, lien actif ---- */
  var nav = $(".nav");
  function navState() { if (nav) nav.classList.toggle("scrolled", window.scrollY > 24); }
  navState();
  window.addEventListener("scroll", navState, { passive: true });

  var burger = $(".burger");
  function setMenu(open) {
    root.classList.toggle("menu-open", open);
    doc.body.style.overflow = open ? "hidden" : "";
    if (burger) burger.setAttribute("aria-expanded", String(open));
  }
  if (burger) {
    burger.addEventListener("click", function () { setMenu(!root.classList.contains("menu-open")); });
    $$(".mobile-menu a").forEach(function (a) { a.addEventListener("click", function () { setMenu(false); }); });
    doc.addEventListener("keydown", function (e) { if (e.key === "Escape") setMenu(false); });
  }

  var spyLinks = $$('.nav-links a[href^="#"]');
  var spyTargets = spyLinks.map(function (a) { return doc.getElementById(a.getAttribute("href").slice(1)); });
  function spy() {
    var mid = window.innerHeight * 0.4, active = -1;
    spyTargets.forEach(function (t, i) {
      if (!t) return;
      var r = t.getBoundingClientRect();
      if (r.top < mid && r.bottom > mid) active = i;
    });
    spyLinks.forEach(function (a, i) { a.classList.toggle("active", i === active); });
  }
  if (spyLinks.length) { spy(); window.addEventListener("scroll", spy, { passive: true }); }

  /* ---- Apparition au défilement ---- */
  var rv = $$(".rv");
  if ("IntersectionObserver" in window && !reduced) {
    var rvObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); rvObs.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    rv.forEach(function (el) { rvObs.observe(el); });
  } else {
    rv.forEach(function (el) { el.classList.add("in"); });
  }

  /* ---- Mur de créas du hero : les vidéos ne chargent et ne jouent que visibles ---- */
  var wallVideos = $$(".wall video[data-src]");
  var saveData = navigator.connection && navigator.connection.saveData;
  if (wallVideos.length && "IntersectionObserver" in window && !reduced && !saveData) {
    var vObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting) {
          if (!v.src) v.src = v.dataset.src;
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
        } else if (!v.paused) {
          v.pause();
        }
      });
    }, { threshold: 0.2 });
    wallVideos.forEach(function (v) { vObs.observe(v); });
  }

  /* ---- Vignettes de créas (carrousel de l'accueil et grille du portfolio) ---- */
  function ytThumb(img, id) {
    // miniature verticale des Shorts, avec repli sur la miniature classique
    img.src = "https://i.ytimg.com/vi/" + id + "/oardefault.jpg";
    img.onerror = function () { img.onerror = null; img.src = "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"; };
  }
  function creaNode(c) {
    var el = doc.createElement("div");
    el.className = "crea";
    el.dataset.cat = c.cat;
    if (c.yt) el.dataset.yt = c.yt; else el.dataset.img = c.img;
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", (c.yt ? "Lire la vidéo : " : "Agrandir la créa : ") + c.label);
    var img = doc.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;
    if (c.yt) ytThumb(img, c.yt); else img.src = c.img;
    el.appendChild(img);
    el.insertAdjacentHTML("beforeend",
      '<span class="badge">' + c.label + "</span>" +
      '<span class="play">' + icon(c.yt ? "play" : "zoom", c.yt ? "fill" : "") + "</span>");
    return el;
  }
  var creas = window.IF_CREAS || [];

  /* Miniatures des témoignages */
  $$(".testi[data-yt]").forEach(function (t) {
    var img = $("img", t);
    if (img) ytThumb(img, t.dataset.yt);
  });

  /* ---- Carrousel ---- */
  var track = $("#crea-track");
  if (track && creas.length) {
    creas.forEach(function (c) { track.appendChild(creaNode(c)); });
    var bar = $("#crea-progress");
    var max = function () { return Math.max(1, track.scrollWidth - track.clientWidth); };
    var step = function () { var f = track.firstElementChild; return f ? f.offsetWidth + 16 : 280; };
    var upd = function () {
      if (!bar) return;
      var ratio = track.clientWidth / track.scrollWidth;
      var pos = track.scrollLeft / max();
      bar.style.width = (ratio * 100) + "%";
      bar.style.transform = "translateX(" + (pos * (1 / ratio - 1) * 100) + "%)";
    };
    track.addEventListener("scroll", function () { requestAnimationFrame(upd); }, { passive: true });
    window.addEventListener("resize", upd);
    upd();
    var prev = $("#crea-prev"), next = $("#crea-next");
    if (prev) prev.addEventListener("click", function () { track.scrollBy({ left: -step() * 2, behavior: "smooth" }); });
    if (next) next.addEventListener("click", function () { track.scrollBy({ left: step() * 2, behavior: "smooth" }); });

    // glisser à la souris
    var down = false, moved = 0, startX = 0, startL = 0;
    track.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      down = true; moved = 0; startX = e.clientX; startL = track.scrollLeft;
    });
    window.addEventListener("pointermove", function (e) {
      if (!down) return;
      var dx = e.clientX - startX;
      moved = Math.max(moved, Math.abs(dx));
      if (moved > 6) { track.classList.add("dragging"); track.scrollLeft = startL - dx; }
    });
    window.addEventListener("pointerup", function () {
      if (!down) return;
      down = false;
      if (moved > 6) {
        suppressClick = true;
        setTimeout(function () { suppressClick = false; track.classList.remove("dragging"); }, 60);
      }
    });
  }
  var suppressClick = false;

  /* ---- Portfolio : grille et filtres ---- */
  var grid = $("#pf-grid");
  if (grid && creas.length) {
    creas.forEach(function (c) { grid.appendChild(creaNode(c)); });
    var pills = $$(".pill[data-filter]");
    var empty = $("#pf-empty"), total = $("#pf-total");
    pills.forEach(function (p) {
      var f = p.dataset.filter;
      var n = f === "all" ? creas.length : creas.filter(function (c) { return c.cat === f; }).length;
      p.insertAdjacentHTML("beforeend", " <small>" + n + "</small>");
      p.setAttribute("aria-pressed", String(p.classList.contains("active")));
      p.addEventListener("click", function () {
        pills.forEach(function (o) { o.classList.toggle("active", o === p); o.setAttribute("aria-pressed", String(o === p)); });
        var shown = 0;
        $$(".crea", grid).forEach(function (el) {
          var ok = f === "all" || el.dataset.cat === f;
          el.classList.toggle("hide", !ok);
          if (ok) shown++;
        });
        if (empty) empty.classList.toggle("show", shown === 0);
        if (total) total.textContent = shown;
      });
    });
    if (total) total.textContent = creas.length;
  }

  /* ---- Visionneuse : vidéo YouTube ou image ---- */
  var lb = $("#lightbox"), lastFocus = null;
  function openMedia(node) {
    if (!lb) return;
    var old = $(".lb-media", lb);
    if (old) old.remove();
    lb.appendChild(node);
    lastFocus = doc.activeElement;
    lb.classList.add("open");
    lb.setAttribute("aria-hidden", "false");
    doc.body.style.overflow = "hidden";
    var close = $(".lb-close", lb);
    if (close) setTimeout(function () { close.focus(); }, 30);
  }
  function closeLightbox() {
    if (!lb || !lb.classList.contains("open")) return;
    lb.classList.remove("open");
    lb.setAttribute("aria-hidden", "true");
    doc.body.style.overflow = "";
    var m = $(".lb-media", lb);
    if (m) m.remove();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function activate(t) {
    var box = doc.createElement("div");
    if (t.dataset.yt) {
      box.className = "lb-media is-video";
      var f = doc.createElement("iframe");
      f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(t.dataset.yt) + "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
      f.title = "Créa IconFlow";
      f.allow = "accelerometer; autoplay; encrypted-media; picture-in-picture";
      f.allowFullscreen = true;
      box.appendChild(f);
    } else {
      box.className = "lb-media is-img";
      var img = doc.createElement("img");
      img.src = t.dataset.img;
      img.alt = "Créa statique IconFlow";
      box.appendChild(img);
    }
    openMedia(box);
  }
  var TILE = "[data-yt], [data-img]";
  doc.addEventListener("click", function (e) {
    var t = e.target.closest(TILE);
    if (!t) return;
    if (suppressClick) { e.preventDefault(); return; }
    activate(t);
  });
  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeLightbox();
    if (e.key === "Tab" && lb && lb.classList.contains("open")) { e.preventDefault(); var c = $(".lb-close", lb); if (c) c.focus(); }
    if (e.key !== "Enter" && e.key !== " ") return;
    var t = e.target.closest && e.target.closest(TILE);
    if (!t || e.target !== t) return;
    e.preventDefault();
    activate(t);
  });
  if (lb) lb.addEventListener("click", function (e) { if (e.target === lb || e.target.closest(".lb-close")) closeLightbox(); });

  /* ---- Méthode : les étapes s'allument au fil du défilement ---- */
  var steps = $$(".step");
  if (steps.length) {
    var stepState = function () {
      var line = window.innerHeight * 0.72;
      steps.forEach(function (st) { st.classList.toggle("on", st.getBoundingClientRect().top < line); });
    };
    stepState();
    window.addEventListener("scroll", stepState, { passive: true });
    window.addEventListener("resize", stepState);
  }

  /* ---- FAQ : accordéon accessible ---- */
  $$(".faq-item").forEach(function (item, i) {
    var q = $(".faq-q", item), a = $(".faq-a", item);
    if (!q || !a) return;
    a.id = "faq-a-" + (i + 1);
    q.setAttribute("aria-controls", a.id);
    q.setAttribute("aria-expanded", "false");
    q.addEventListener("click", function () {
      var open = !item.classList.contains("open");
      $$(".faq-item.open").forEach(function (o) {
        if (o === item) return;
        o.classList.remove("open");
        $(".faq-q", o).setAttribute("aria-expanded", "false");
      });
      item.classList.toggle("open", open);
      q.setAttribute("aria-expanded", String(open));
    });
  });

  /* ---- Réservation iClosed : chargement et solution de secours ---- */
  var cal = $(".cal");
  var widget = cal && $(".iclosed-widget", cal);
  function calReady() { return !!(widget && widget.querySelector("iframe")); }
  if (widget) {
    var markReady = function () { if (calReady()) { cal.classList.add("ready"); cal.classList.remove("failed"); } };
    new MutationObserver(markReady).observe(widget, { childList: true, subtree: true });
    markReady();
    setTimeout(function () { if (!calReady()) cal.classList.add("failed"); }, 9000);
  }
  // Boutons « popup » : si le widget iClosed est chargé il ouvre sa fenêtre ;
  // sinon le lien garde son comportement normal (ancre ou nouvel onglet).
  $$('[data-embed-type="popup"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (window.__iclosedLoaded) e.preventDefault();
    });
  });

  /* ---- Bouton flottant mobile : visible après le hero, masqué près du calendrier ---- */
  var sticky = $(".sticky-cta"), hero = $(".hero"), book = $("#reserver");
  if (sticky && hero) {
    var stickyState = function () {
      var past = hero.getBoundingClientRect().bottom < 80;
      var nearBook = false;
      if (book) { var r = book.getBoundingClientRect(); nearBook = r.top < window.innerHeight * 0.8 && r.bottom > 0; }
      var atEnd = window.innerHeight + window.scrollY > doc.body.scrollHeight - 260;
      sticky.classList.toggle("show", past && !nearBook && !atEnd);
    };
    stickyState();
    window.addEventListener("scroll", stickyState, { passive: true });
  }

  /* ---- Année du pied de page ---- */
  var y = $("#year");
  if (y) y.textContent = new Date().getFullYear();
})();
