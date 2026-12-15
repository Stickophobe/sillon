// Commun à Sillon et Fonte (copie identique dans les deux dépôts). Bloque aussi le zoom.
// 1. Mise à jour du code : le service worker est vérifié sans cache HTTP à chaque ouverture et à
//    chaque retour au premier plan ; quand une nouvelle version prend la main, la page se recharge.
// 2. Tirer pour actualiser : Safari le fait dans un onglet, mais pas une appli ajoutée à l'écran
//    d'accueil. Ici, un geste vers le bas en haut de page recharge l'appli.
(() => {
  // Pas de zoom (pincement ni double tape) : Safari ignore « user-scalable=no » seul.
  for (const g of ["gesturestart", "gesturechange"]) addEventListener(g, (e) => e.preventDefault(), { passive: false });
  addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  document.documentElement.style.touchAction = "manipulation";
  const zoomCss = document.createElement("style");
  zoomCss.textContent = "input, select, textarea { font-size: max(16px, 1em); }";  // pas de zoom à la saisie
  document.head.appendChild(zoomCss);

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    const avaitControleur = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
    let recharge = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (avaitControleur && !recharge) { recharge = true; location.reload(); }
    });
  }

  const autonome = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!autonome) return;  // dans le navigateur, son propre geste suffit

  const SEUIL = 70;
  const ind = document.createElement("div");
  ind.setAttribute("aria-hidden", "true");
  ind.style.cssText = "position:fixed;left:50%;top:0;z-index:9999;width:34px;height:34px;margin-left:-17px;border-radius:50%;"
    + "background:#fff;color:#333;box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;"
    + "font:20px/1 -apple-system,system-ui,sans-serif;transform:translateY(-50px);opacity:0;pointer-events:none;"
    + "transition:transform .2s,opacity .2s";
  ind.textContent = "↓";
  document.body.appendChild(ind);

  // Un geste dans une zone déjà défilée (fiche ouverte, liste interne) ne compte pas.
  const enHaut = (el) => {
    if (window.scrollY > 0 || (el && el.closest && el.closest("[data-sans-actualiser]"))) return false;
    for (; el && el !== document.body; el = el.parentElement) if (el.scrollTop > 0) return false;
    return true;
  };
  let y0 = null, tire = 0, enCours = false;
  addEventListener("touchstart", (e) => {
    y0 = !enCours && e.touches.length === 1 && enHaut(e.target) ? e.touches[0].clientY : null;
    tire = 0;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    tire = Math.max(0, (e.touches[0].clientY - y0) / 2);
    if (!tire) return;
    ind.style.transition = "none";
    ind.style.opacity = Math.min(1, tire / SEUIL);
    ind.style.transform = `translateY(${Math.min(tire, SEUIL + 20) - 40}px) rotate(${tire >= SEUIL ? 180 : 0}deg)`;
  }, { passive: true });
  addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    ind.style.transition = "";
    if (tire < SEUIL) { ind.style.opacity = 0; ind.style.transform = "translateY(-50px)"; return; }
    enCours = true;
    ind.textContent = "↻";
    ind.style.transform = `translateY(${SEUIL - 30}px)`;
    const maj = navigator.serviceWorker ? navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {}) : Promise.resolve();
    Promise.race([maj, new Promise((ok) => setTimeout(ok, 1500))]).then(() => location.reload());
  });
})();
