"use strict";
// Sillon : statistiques d'écoute. Données produites sur le Mac par construire.py (data.json).
// artistes : [nom, photo]
// disques  : [nom, artiste, année, genre (A, E, S), pochette, virtuel, deluxe de, œuvres[]]
// oeuvres  : [titre, artistes[], durée (s), écoutes totales, disques[] (principal d'abord), dernière écoute]

const PREF = "sillon-reglages";
const etat = Object.assign({ vue: "morceaux", periode: "tout", mesure: "duree", unite: "h", top: "100", genre: "A", filtre: "" },
  JSON.parse(localStorage.getItem(PREF) || "{}"));
etat.filtre = "";
let D = null, oeuvresArtiste = null;
const $ = (s) => document.querySelector(s);

const iso = (d) => d.toISOString().slice(0, 10);
const dateFr = (s) => { const [a, m, j] = s.split("-"); return `${j}/${m}/${a}`; };
const nombre = (n) => Math.round(n).toLocaleString("fr-FR");
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function duree(s) {
  if (etat.unite === "j" && s >= 8640) {  // en jours dès 0,1 jour (2 h 24)
    const j = s / 86400;
    return `${j >= 100 ? nombre(j) : j.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} j`;
  }
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  if (h >= 100) return `${nombre(h)} h`;
  if (h) return `${h} h ${String(m).padStart(2, "0")}`;
  if (s < 60) return `${Math.round(s)} s`;
  return `${m} min`;
}
const GENRES = { A: "Album", E: "EP", S: "Single" };

function debutPeriode() {
  const auj = new Date();
  if (etat.periode === "7") return iso(new Date(auj - 6 * 864e5));
  if (etat.periode === "30") return iso(new Date(auj - 29 * 864e5));
  if (etat.periode === "annee") return `${auj.getFullYear()}-01-01`;
  return null;
}

function ecoutes() {
  const debut = debutPeriode();
  if (!debut) return D.oeuvres.map((o) => o[3]);
  const c = new Float64Array(D.oeuvres.length);
  for (const [date, liste] of Object.entries(D.jours)) if (date >= debut) for (const [w, n] of liste) c[w] += n;
  return c;
}

// Un groupe = un morceau, un disque ou un artiste, avec les œuvres qu'il crédite.
function groupes(c) {
  const res = [];
  const mesure = (oeuvres) => {
    let n = 0, t = 0;
    for (const w of oeuvres) { n += c[w]; t += c[w] * D.oeuvres[w][2]; }
    return { n, t };
  };
  if (etat.vue === "morceaux") {
    D.oeuvres.forEach((o, w) => {
      if (!c[w]) return;
      const dq = D.disques[o[4][0]];
      res.push({ type: "m", id: w, oeuvres: [w], n: c[w], t: c[w] * o[2], moy: c[w] * o[2], titre: o[0],
        sous: `${o[1].map((a) => D.artistes[a][0]).join(", ")}${dq ? " · " + dq[0] : ""}`, image: dq ? dq[4] : "", rond: false });
    });
  } else if (etat.vue === "albums") {
    D.disques.forEach((d, k) => {
      if (etat.genre !== "tous" && d[3] !== etat.genre) return;
      const { n, t } = mesure(d[7]);
      if (!n) return;
      let sous = `${d[1]}${d[2] ? " · " + d[2] : ""}`;
      if (etat.genre === "tous") sous += ` · ${GENRES[d[3]]}`;
      if (d[6]) sous += " · deluxe";
      res.push({ type: "d", id: k, oeuvres: d[7], n, t, moy: t / d[7].length, titre: d[0], sous, image: d[4], rond: false, virtuel: d[5] });
    });
  } else {
    oeuvresArtiste.forEach((ws, a) => {
      if (!ws.length) return;
      const { n, t } = mesure(ws);
      if (!n) return;
      res.push({ type: "a", id: a, oeuvres: ws, n, t, moy: t / ws.length, titre: D.artistes[a][0],
        sous: `${ws.length} morceau${ws.length > 1 ? "x" : ""}`, image: D.artistes[a][1], rond: true });
    });
  }
  return res;
}

const valeur = (g) => (etat.mesure === "ecoutes" ? g.n : etat.mesure === "duree" ? g.t : g.moy);
const afficheValeur = (g) => (etat.mesure === "ecoutes" ? nombre(g.n) : duree(valeur(g)));
const secondaire = (g) => (etat.mesure === "ecoutes" ? duree(g.t) : etat.mesure === "duree" ? `${nombre(g.n)} écoutes` :
  g.type === "m" ? `${nombre(g.n)} écoutes` : `par morceau`);

function classement() {
  const c = ecoutes();
  let liste = groupes(c);
  if (etat.filtre) {
    const mots = norm(etat.filtre).split(/\s+/);
    liste = liste.filter((g) => { const t = norm(g.titre + " " + g.sous); return mots.every((m) => t.includes(m)); });
  }
  // En moyenne, un disque ou un artiste d'un seul titre écraserait tout : 3 morceaux minimum (sauf singles).
  if (etat.mesure === "moyenne" && !(etat.vue === "albums" && etat.genre === "S")) liste = liste.filter((g) => g.oeuvres.length >= 3);
  liste.sort((a, b) => valeur(b) - valeur(a));
  liste = liste.slice(0, +etat.top);
  // Temps total sans double compte : chaque œuvre une seule fois.
  const vues = new Set();
  let total = 0;
  for (const g of liste) for (const w of g.oeuvres) if (!vues.has(w)) { vues.add(w); total += c[w] * D.oeuvres[w][2]; }
  return { liste, total, c };
}

function vignette(src, titre, rond) {
  const el = document.createElement(src ? "img" : "div");
  el.className = "vignette" + (rond ? " rond" : "");
  if (src) { el.loading = "lazy"; el.src = src; el.alt = ""; el.onerror = () => el.replaceWith(vignette("", titre, rond)); }
  else el.textContent = (titre || "?").trim().charAt(0).toUpperCase();
  return el;
}

function ligne(rang, g, max) {
  const li = document.createElement("li");
  li.className = "el";
  const pct = max ? Math.max(1.5, (valeur(g) / max) * 100) : 0;
  li.innerHTML = `<span class="rang">${rang}</span><span class="img"></span><span class="txt"><div class="t"></div><div class="s"></div>
    <span class="barre" style="width:${pct}%"></span></span><span class="v">${afficheValeur(g)}<small>${secondaire(g)}</small></span>`;
  li.querySelector(".img").appendChild(vignette(g.image, g.titre, g.rond));
  li.querySelector(".t").textContent = g.titre;
  li.querySelector(".s").textContent = g.sous;
  if (g.virtuel) li.querySelector(".s").textContent += " · absent de ta bibliothèque";
  li.onclick = () => ouvrirFiche(g);
  return li;
}

function rendre() {
  localStorage.setItem(PREF, JSON.stringify(etat));
  document.querySelectorAll("[data-v],[data-p],[data-m],[data-g],[data-u]").forEach((b) => {
    const [k, v] = Object.entries(b.dataset)[0];
    b.classList.toggle("actif", etat[{ v: "vue", p: "periode", m: "mesure", g: "genre", u: "unite" }[k]] === v);
  });
  $("#top").value = etat.top;
  $("#genres").hidden = etat.vue !== "albums";
  $("[data-m=moyenne]").disabled = etat.vue === "morceaux";
  if (etat.vue === "morceaux" && etat.mesure === "moyenne") etat.mesure = "duree";
  const { liste, total } = classement();
  const ol = $("#liste");
  ol.innerHTML = "";
  const max = liste.length ? valeur(liste[0]) : 0;
  const frag = document.createDocumentFragment();
  liste.forEach((g, k) => frag.appendChild(ligne(k + 1, g, max)));
  ol.appendChild(frag);
  const debut = debutPeriode();
  if (!liste.length) ol.innerHTML = `<li class="vide">${debut ? "Aucune écoute constatée sur cette période pour l'instant." : "Aucun résultat."}</li>`;
  $("#total").textContent = duree(total);
  let info = `Mis à jour le ${dateFr(D.genere.slice(0, 10))} à ${D.genere.slice(11, 16)}`;
  if (debut && debut < D.debut) info += ` · suivi jour par jour depuis le ${dateFr(D.debut)}`;
  if (etat.mesure === "moyenne") info += " · temps moyen par morceau";
  $("#info").textContent = info;
}

function ouvrirFiche(g) {
  const c = ecoutes();
  $("#fiche-img").innerHTML = "";
  $("#fiche-img").appendChild(vignette(g.image, g.titre, g.rond));
  $("#fiche-titre").textContent = g.titre;
  const ol = $("#fiche-liste");
  ol.innerHTML = "";
  let sous = g.sous, note = "";
  if (g.type === "m") {
    const o = D.oeuvres[g.id];
    sous = o[1].map((a) => D.artistes[a][0]).join(", ");
    note = `${duree(o[2])} · ${nombre(o[3])} écoutes depuis toujours${o[5] ? " · dernière le " + dateFr(o[5]) : ""}`;
    $("#fiche-sous-titre").textContent = "Présent sur";
    o[4].forEach((k) => {
      const d = D.disques[k];
      ol.appendChild(ligne("", { type: "d", id: k, oeuvres: d[7], n: c[g.id], t: c[g.id] * o[2], moy: c[g.id] * o[2], titre: d[0],
        sous: `${GENRES[d[3]]}${d[6] ? " deluxe" : ""}${d[2] ? " · " + d[2] : ""}`, image: d[4], rond: false, virtuel: d[5] }, 0));
    });
  } else {
    const items = g.oeuvres.map((w) => {
      const o = D.oeuvres[w], dq = D.disques[o[4][0]];
      return { type: "m", id: w, oeuvres: [w], n: c[w], t: c[w] * o[2], moy: c[w] * o[2], titre: o[0],
        sous: g.type === "d" ? o[1].map((a) => D.artistes[a][0]).join(", ") : dq ? dq[0] : "", image: dq ? dq[4] : "" };
    }).sort((a, b) => b.t - a.t || b.n - a.n);
    const max = items.length ? valeur(items[0]) : 0;
    items.forEach((x, k) => ol.appendChild(ligne(k + 1, x, max)));
    note = `${duree(g.t)} · ${nombre(g.n)} écoutes · ${duree(g.moy)} par morceau en moyenne`;
    if (g.type === "d") {
      const d = D.disques[g.id];
      if (d[6]) note += ` · édition deluxe : seuls les morceaux absents de « ${d[6]} » comptent ici`;
      if (d[5]) note += " · album d'origine retrouvé dans le catalogue Apple, absent de ta bibliothèque";
    }
    $("#fiche-sous-titre").textContent = "Morceaux";
  }
  $("#fiche-sous").textContent = sous;
  $("#fiche-note").textContent = note;
  $("#fiche").hidden = false;
}

function demarrer() {
  document.querySelectorAll("[data-v],[data-p],[data-m],[data-g],[data-u]").forEach((b) => {
    b.onclick = () => {
      const [k, v] = Object.entries(b.dataset)[0];
      etat[{ v: "vue", p: "periode", m: "mesure", g: "genre", u: "unite" }[k]] = v;
      window.scrollTo(0, 0);
      rendre();
    };
  });
  $("#top").onchange = (e) => { etat.top = e.target.value; rendre(); };
  let t;
  $("#filtre").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { etat.filtre = e.target.value.trim(); rendre(); }, 150); };
  $("#fermer").onclick = () => { $("#fiche").hidden = true; };
  $("#fiche").onclick = (e) => { if (e.target.id === "fiche") $("#fiche").hidden = true; };
  fetch("data.json?t=" + Date.now()).then((r) => r.json()).then((d) => {
    D = d;
    oeuvresArtiste = D.artistes.map(() => []);
    D.oeuvres.forEach((o, w) => o[1].forEach((a) => oeuvresArtiste[a].push(w)));
    rendre();
  }).catch(() => { $("#liste").innerHTML = `<li class="vide">Impossible de charger les données.</li>`; });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
}
demarrer();
