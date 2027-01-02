"use strict";
// Sillon : statistiques d'écoute. Données produites sur le Mac par construire.py (data.json).
// artistes : [nom, photo]
// disques  : [nom, artiste, année, genre (A, E, S, X), pochette, virtuel, prolonge (album d'origine), œuvres[], artistes[]]
// oeuvres  : [titre, artistes[], durée (s), écoutes totales, disques[] (principal d'abord), dernière écoute, mois d'ajout, étoilé (0 ou 1),
//            autres enregistrements du même titre (œuvres)]

const PREF = "sillon-reglages";
const etat = Object.assign({ vue: "morceaux", periode: "tout", mesure: "duree", aff: "total", unite: "h", top: "100",
  genre: "A", mode: "liste", grain: "classement", graphe: "empile", etoile: false, filtre: "" }, JSON.parse(localStorage.getItem(PREF) || "{}"));
if (etat.mesure === "moyenne") etat.mesure = "duree";
etat.filtre = "";
let D = null, oeuvresArtiste = null;
let TOUT = null, ETOILES = null;  // toutes les données, et les mêmes réduites aux morceaux étoilés
const $ = (s) => document.querySelector(s);
const CLES = { v: "vue", p: "periode", m: "mesure", g: "genre", u: "unite", a: "aff", o: "mode", t: "graphe" };
const BOUTONS = "[data-v],[data-p],[data-m],[data-g],[data-u],[data-a],[data-o],[data-t]";
// Axes datés (écoutes jour par jour) ou non datés (calculés sur les compteurs, valables depuis toujours).
const DATES = ["semaine", "mois", "annee"];
const FORMES = ["classement", "camembert", "mosaique", "concentration", "types", "decennies", "calendrier", "rangs"];  // graphiques sans axe de temps
const AXES = { classement: "classement", sortie: "année de sortie", ajout: "année d'ajout", semaine: "semaine", mois: "mois", annee: "année" };
if (![...FORMES, "sortie", "ajout", "semaine", "mois", "annee"].includes(etat.grain)) etat.grain = "classement";
// Palette catégorielle de référence (8 teintes, ordre fixe), étapes claires et sombres.
const SOMBRE = matchMedia("(prefers-color-scheme: dark)").matches;
const TEINTES = SOMBRE ? ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"]
  : ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const GRIS = SOMBRE ? "#5a5a5a" : "#b8b8b8";

const JOUR = 864e5;
const iso = (d) => d.toISOString().slice(0, 10);
const auj = () => iso(new Date());
const decale = (s, j) => iso(new Date(new Date(s + "T12:00:00Z").getTime() + j * JOUR));
const dateFr = (s) => { const [a, m, j] = s.split("-"); return `${j}/${m}/${a}`; };
const nombre = (n) => Math.round(n).toLocaleString("fr-FR");
const nombreCourt = (n) => (n < 10 && n % 1 ? n.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : nombre(n));
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const echap = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
function duree(s) {
  if (etat.unite === "j" && s >= 8640) {  // en jours dès 0,1 jour
    const j = s / 86400;
    return `${j >= 100 ? nombre(j) : j.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} j`;
  }
  const mn = Math.round(s / 60), h = Math.floor(mn / 60), m = mn % 60;  // pas de « 7 h 60 »
  if (h >= 100) return `${nombre(s / 3600)} h`;
  if (h) return `${h} h ${String(m).padStart(2, "0")}`;
  if (s < 60) return `${Math.round(s)} s`;
  return `${m} min`;
}
const BEST = "ses albums d'origine";  // marqueur des best of dans data.json
const GENRES = { A: "Album", E: "EP", S: "Single", X: "Recueil perso" };

// ---------------------------------------------------------------- filtre étoile
// Le filtre réduit les données elles-mêmes : rangs, totaux, albums, artistes, graphiques et fiches
// ne comptent alors que les morceaux étoilés. Les numéros d'œuvre ne changent pas.
function preparer(d) {
  const parArtiste = d.artistes.map(() => []);
  d.oeuvres.forEach((o, w) => { if (!d.garde || d.garde[w]) o[1].forEach((a) => parArtiste[a].push(w)); });
  return { d, parArtiste };
}
function reduireEtoiles(d) {
  const garde = d.oeuvres.map((o) => o[7] === 1);
  const jours = {};
  for (const [date, l] of Object.entries(d.jours)) jours[date] = l.filter(([w]) => garde[w]);
  return { ...d, garde, jours,
    oeuvres: d.oeuvres.map((o, w) => (garde[w] ? o : o.map((x, i) => (i === 3 ? 0 : x)))),
    disques: d.disques.map((q) => q.map((x, i) => (i === 7 ? x.filter((w) => garde[w]) : x))) };
}
function choisirDonnees() {
  if (etat.etoile && !ETOILES) ETOILES = preparer(reduireEtoiles(TOUT.d));
  const s = etat.etoile ? ETOILES : TOUT;
  D = s.d;
  oeuvresArtiste = s.parArtiste;
}

// ---------------------------------------------------------------- périodes
function bornes() {
  const a = auj();
  if (etat.periode === "7") return { debut: decale(a, -6), avant: [decale(a, -13), decale(a, -6)] };
  if (etat.periode === "30") return { debut: decale(a, -29), avant: [decale(a, -59), decale(a, -29)] };
  if (etat.periode === "annee") { const y = +a.slice(0, 4); return { debut: `${y}-01-01`, avant: [`${y - 1}-01-01`, `${y}-01-01`] }; }
  return { debut: null, avant: [null, decale(a, -6)] };  // « toujours » comparé à il y a 7 jours
}
function compter(debut, fin) {  // écoutes par œuvre sur [debut, fin[ ; debut null = depuis toujours
  if (debut === null && !fin) return D.oeuvres.map((o) => o[3]);
  const c = new Float64Array(D.oeuvres.length);
  if (debut === null) {  // tout, moins ce qui a été écouté depuis « fin »
    D.oeuvres.forEach((o, w) => { c[w] = o[3]; });
    for (const [date, l] of Object.entries(D.jours)) if (date >= fin) for (const [w, n] of l) c[w] -= n;
    return c;
  }
  for (const [date, l] of Object.entries(D.jours)) if (date >= debut && (!fin || date < fin)) for (const [w, n] of l) c[w] += n;
  return c;
}
// Les flèches n'ont de sens que si la période précédente est entièrement suivie.
const comparable = (b) => (b.debut === null ? D.debut <= b.avant[1] : D.debut <= b.avant[0]);

// ---------------------------------------------------------------- classements
// Durée exacte, affichée seulement quand le même titre existe en plusieurs enregistrements.
const minutes = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const dureeVersion = (o) => (o[8] && o[8].length ? " · " + minutes(o[2]) : "");
function groupes(c, vue = etat.vue, tous = false) {  // tous : garder aussi ce qui n'a aucune écoute
  const res = [];
  const somme = (ws) => { let n = 0, t = 0; for (const w of ws) { n += c[w]; t += c[w] * D.oeuvres[w][2]; } return { n, t }; };
  if (vue === "morceaux") {
    D.oeuvres.forEach((o, w) => {
      if (!c[w] && !(tous && (!D.garde || D.garde[w]))) return;
      const dq = D.disques[o[4][0]];
      res.push({ type: "m", id: w, oeuvres: [w], n: c[w], t: c[w] * o[2], titre: o[0],
        sous: `${o[1].map((a) => D.artistes[a][0]).join(", ")}${dureeVersion(o)}${dq ? " · " + dq[0] : ""}`, image: dq ? dq[4] : "" });
    });
  } else if (vue === "albums") {
    D.disques.forEach((d, k) => {
      // X : recueil fait main (« Miscellaneous », « Remixes »…), pas un vrai disque : hors classement.
      if (d[3] === "X" || (etat.genre !== "tous" && d[3] !== etat.genre) || !d[7].length) return;
      const { n, t } = somme(d[7]);
      if (!n && !tous) return;
      let sous = `${d[1]}${d[2] ? " · " + d[2] : ""}`;
      if (etat.genre === "tous") sous += ` · ${GENRES[d[3]]}`;
      if (d[6]) sous += d[6] === BEST ? " · best of" : " · deluxe";
      res.push({ type: "d", id: k, oeuvres: d[7], n, t, titre: d[0], sous, image: d[4] });
    });
  } else {
    oeuvresArtiste.forEach((ws, a) => {
      if (!ws.length) return;
      const { n, t } = somme(ws);
      if (!n && !tous) return;
      res.push({ type: "a", id: a, oeuvres: ws, n, t, titre: D.artistes[a][0],
        sous: `${ws.length} morceau${ws.length > 1 ? "x" : ""}`, image: D.artistes[a][1], rond: true });
    });
  }
  return res;
}
const cleTri = (g) => (etat.mesure === "ecoutes" ? g.n : g.t);
function trier(c) {
  // Le rang est celui du classement complet : un filtre masque des lignes sans renuméroter.
  let liste = groupes(c).sort((a, b) => cleTri(b) - cleTri(a) || b.n - a.n);
  liste.forEach((g, k) => { g.rang = k + 1; });
  return filtrer(liste);
}
function filtrer(liste) {
  if (!etat.filtre) return liste;
  const mots = norm(etat.filtre).split(/\s+/);
  return liste.filter((g) => { const t = norm(g.titre + " " + g.sous); return mots.every((m) => t.includes(m)); });
}
// Nombres sous les onglets, tous filtres compris (étoile, recherche, type de disque, période).
// « Toujours » : toute la bibliothèque, même jamais écoutée ; sinon, ce qui a été écouté sur la période.
function compterOnglets(c, tous) {
  document.querySelectorAll("#vues button").forEach((b) => {
    b.querySelector("small").textContent = nombre(filtrer(groupes(c, b.dataset.v, tous)).length);
  });
}

// Affichage : total ou moyenne par morceau. La moyenne ne change jamais le classement.
const enMoyenne = (g) => etat.aff === "moyenne" && g.type !== "m";
const valN = (g) => (enMoyenne(g) ? g.n / g.oeuvres.length : g.n);
const valT = (g) => (enMoyenne(g) ? g.t / g.oeuvres.length : g.t);
const principal = (g) => (etat.mesure === "ecoutes" ? nombreCourt(valN(g)) : duree(valT(g)));
const secondaire = (g) => (etat.mesure === "ecoutes" ? duree(valT(g)) : `${nombreCourt(valN(g))} écoute${valN(g) >= 2 ? "s" : ""}`)
  + (enMoyenne(g) ? " / morceau" : "");

// ---------------------------------------------------------------- liste
function vignette(src, titre, rond) {
  const el = document.createElement(src ? "img" : "div");
  el.className = "vignette" + (rond ? " rond" : "");
  if (src) { el.loading = "lazy"; el.src = src; el.alt = ""; el.onerror = () => el.replaceWith(vignette("", titre, rond)); }
  else el.textContent = (titre || "?").trim().charAt(0).toUpperCase();
  return el;
}
function fleche(rang, avant) {
  if (avant === undefined) return "";
  if (avant === null) return `<span class="fl nouv" title="Absent du classement précédent">nouv.</span>`;
  const d = avant - rang;
  if (!d) return `<span class="fl egal" title="Même place">=</span>`;
  return d > 0 ? `<span class="fl haut" title="Gagne ${d} place${d > 1 ? "s" : ""}">▲${d}</span>`
    : `<span class="fl bas" title="Perd ${-d} place${d < -1 ? "s" : ""}">▼${-d}</span>`;
}
function ligne(rang, g, max, avant) {
  const li = document.createElement("li");
  li.className = "el";
  const pct = max ? Math.max(1.5, (cleTri(g) / max) * 100) : 0;
  li.innerHTML = `<span class="rang">${rang}${fleche(rang, avant)}</span><span class="img"></span><span class="txt"><div class="t"></div><div class="s"></div>
    <span class="barre" style="width:${pct}%"></span></span><span class="v">${principal(g)}<small>${secondaire(g)}</small></span>`;
  li.querySelector(".img").appendChild(vignette(g.image, g.titre, g.rond));
  li.querySelector(".t").textContent = g.titre;
  li.querySelector(".s").textContent = g.sous;
  li.onclick = () => ouvrirFiche(g);
  return li;
}

const PAQUET = 200;
let guetteur = null;
function rendre() {
  if (guetteur) guetteur.disconnect();
  localStorage.setItem(PREF, JSON.stringify(etat));
  document.querySelectorAll(BOUTONS).forEach((b) => {
    const [k, v] = Object.entries(b.dataset)[0];
    b.classList.toggle("actif", etat[CLES[k]] === v);
  });
  $("#etoile").classList.toggle("actif", etat.etoile);
  $("#etoile").setAttribute("aria-pressed", etat.etoile);
  $("#top").value = etat.top;
  $("#axe").value = etat.grain;
  $("#types").hidden = FORMES.includes(etat.grain);
  $("#genres").hidden = etat.vue !== "albums";
  document.querySelectorAll("[data-a]").forEach((b) => { b.disabled = etat.vue === "morceaux"; });
  $("#reglages-graphe").hidden = etat.mode !== "graphique";

  const b = bornes();
  const c = compter(b.debut, null);
  const complete = trier(c);
  const liste = etat.top === "tout" ? complete : complete.slice(0, +etat.top);
  compterOnglets(c, !b.debut);
  // Temps total sans double compte : chaque œuvre une seule fois.
  const vues = new Set();
  let total = 0;
  for (const g of liste) for (const w of g.oeuvres) if (!vues.has(w)) { vues.add(w); total += c[w] * D.oeuvres[w][2]; }
  $("#total").textContent = duree(total);

  let info = `Mis à jour le ${dateFr(D.genere.slice(0, 10))} à ${D.genere.slice(11, 16)}`;
  if (b.debut && b.debut < D.debut) info += ` · suivi jour par jour depuis le ${dateFr(D.debut)}`;
  if (etat.aff === "moyenne" && etat.vue !== "morceaux") info += " · valeurs moyennes par morceau";
  if (etat.etoile) info += " · morceaux étoilés seulement";
  if (etat.vue === "albums" && etat.genre === "tous" && etat.top === "tout" && !etat.filtre) {
    // Morceaux dans aucun vrai disque (« Miscellaneous », « Remixes »…) : écart avec l'onglet Morceaux.
    let n = 0, t = 0;
    c.forEach((x, w) => { if (x && !vues.has(w)) { n++; t += x * D.oeuvres[w][2]; } });
    if (n) info += ` · hors albums : ${duree(t)} (${nombre(n)} morceau${n > 1 ? "x" : ""} sans vrai album : Miscellaneous, Remixes…)`;
  }
  $("#info").textContent = info;

  rendreNouveautes(b, c);
  const ol = $("#liste");
  ol.innerHTML = "";
  if (etat.mode === "graphique") { rendreGraphique(b, liste, c); return; }
  $("#graphique").innerHTML = "";

  let avant;
  if (comparable(b)) {
    avant = new Map();
    trier(compter(b.avant[0], b.avant[1])).forEach((g) => avant.set(g.type + g.id, g.rang));
  }
  const max = liste.length ? cleTri(liste[0]) : 0;
  // Par paquets, au fil du défilement : 24 000 lignes d'un coup figeraient l'iPhone.
  let faits = 0;
  const suite = () => {
    const frag = document.createDocumentFragment();
    liste.slice(faits, faits + PAQUET).forEach((g) => frag.appendChild(ligne(g.rang, g, max, avant ? (avant.get(g.type + g.id) ?? null) : undefined)));
    faits += PAQUET;
    ol.appendChild(frag);
    if (faits < liste.length) guetteur.observe(ol.lastElementChild);
  };
  guetteur = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { guetteur.disconnect(); suite(); } }, { rootMargin: "1500px" });
  suite();
  if (!liste.length) ol.innerHTML = `<li class="vide">${b.debut ? "Aucune écoute constatée sur cette période pour l'instant." : "Aucun résultat."}</li>`;
}

// Nouveautés : écoutés sur la période, jamais avant.
function rendreNouveautes(b, c) {
  const zone = $("#nouveautes");
  zone.innerHTML = "";
  if (!b.debut || etat.mode === "graphique") return;
  const avantP = D.oeuvres.map((o, w) => o[3] - c[w]);
  const nouveaux = trier(c).filter((g) => g.oeuvres.every((w) => avantP[w] <= 0)).slice(0, 15);
  if (!nouveaux.length) return;
  zone.innerHTML = `<h3>Nouveautés</h3><div class="bande"></div>`;
  for (const g of nouveaux) {
    const el = document.createElement("button");
    el.className = "carte";
    el.appendChild(vignette(g.image, g.titre, g.rond));
    el.insertAdjacentHTML("beforeend", `<span class="t"></span><span class="s">${principal(g)}</span>`);
    el.querySelector(".t").textContent = g.titre;
    el.onclick = () => ouvrirFiche(g);
    zone.querySelector(".bande").appendChild(el);
  }
}

// ---------------------------------------------------------------- graphiques
function cleCase(date, grain) {
  if (grain === "mois") return date.slice(0, 7);
  if (grain === "annee") return date.slice(0, 4);
  const d = new Date(date + "T12:00:00Z");
  return decale(date, -((d.getUTCDay() + 6) % 7));  // lundi de la semaine
}
function etiquette(cle, grain) {
  if (!DATES.includes(grain) || grain === "annee") return cle;
  if (grain === "mois") return new Date(cle + "-15T12:00:00Z").toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
  return cle.slice(8, 10) + "/" + cle.slice(5, 7);
}
function agreger(debut, series, grain) {  // séries : [{ws:Set}] → {cles, val[série][case]}
  const cles = [];
  for (let d = debut; d <= auj(); d = decale(d, 1)) { const k = cleCase(d, grain); if (cles[cles.length - 1] !== k) cles.push(k); }
  const pos = new Map(cles.map((k, i) => [k, i]));
  const appart = new Map();
  series.forEach((s, i) => s.ws.forEach((w) => { if (!appart.has(w)) appart.set(w, []); appart.get(w).push(i); }));
  const val = series.map(() => new Float64Array(cles.length));
  for (const [date, l] of Object.entries(D.jours)) {
    if (date < debut) continue;
    const i = pos.get(cleCase(date, grain));
    if (i === undefined) continue;
    for (const [w, n] of l) {
      const ss = appart.get(w);
      if (!ss) continue;
      const v = etat.mesure === "ecoutes" ? n : n * D.oeuvres[w][2];
      for (const s of ss) val[s][i] += v;
    }
  }
  return { cles, val };
}
// Répartition des compteurs de la période (c) selon l'année de sortie ou d'ajout de chaque morceau.
function agregerAnnees(series, grain, c) {
  const an = (w) => {
    const o = D.oeuvres[w];
    if (grain === "ajout") return o[6] ? +o[6].slice(0, 4) : 0;
    const d = D.disques[o[4][0]];
    return d ? d[2] : 0;
  };
  let min = 1e4, max = 0;
  series.forEach((s) => s.ws.forEach((w) => { if (c[w]) { const a = an(w); if (a > 1900) { min = Math.min(min, a); max = Math.max(max, a); } } }));
  if (!max) return { cles: [], val: series.map(() => []) };
  const cles = [];
  for (let a = min; a <= max; a++) cles.push(String(a));
  const val = series.map((s) => {
    const v = new Float64Array(cles.length);
    s.ws.forEach((w) => { const a = an(w); if (c[w] && a >= min) v[a - min] += etat.mesure === "ecoutes" ? c[w] : c[w] * D.oeuvres[w][2]; });
    return v;
  });
  return { cles, val };
}
// Classement en barres horizontales, une seule teinte (chaque barre porte son nom et sa valeur).
function classement(cont, liste) {
  const max = liste.length ? cleTri(liste[0]) : 0;
  cont.innerHTML = "";
  liste.forEach((g, k) => {
    const el = document.createElement("div");
    el.className = "hbarre";
    el.innerHTML = `<span class="n">${g.rang ?? k + 1}</span><span class="nom"></span><span class="val">${principal(g)}</span>
      <span class="piste"><span style="width:${max ? Math.max(0.8, (cleTri(g) / max) * 100) : 0}%;background:${TEINTES[0]}"></span></span>`;
    el.querySelector(".nom").textContent = g.titre;
    el.onclick = () => ouvrirFiche(g);
    cont.appendChild(el);
  });
}
// Valeur d'un morceau sur la période selon la mesure choisie.
const valeur = (c, w) => (etat.mesure === "ecoutes" ? c[w] : c[w] * D.oeuvres[w][2]);
const fmtMesure = (v) => (etat.mesure === "ecoutes" ? nombre(v) + " écoutes" : duree(v));
const pct = (x) => (x >= 0.1 ? Math.round(x * 100) : (x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })) + " %";
// Parts sans double compte : un morceau partagé (featuring, single repris sur l'album) revient au mieux classé.
function parts(liste, c, n) {
  const pris = new Set();
  let total = 0;
  D.oeuvres.forEach((_, w) => { total += valeur(c, w); });
  const tranches = liste.slice(0, n).map((g, k) => {
    let v = 0;
    for (const w of g.oeuvres) if (!pris.has(w)) { pris.add(w); v += valeur(c, w); }
    return { nom: g.titre, v, couleur: TEINTES[k], g };
  });
  let reste = 0;
  for (const g of liste.slice(n)) for (const w of g.oeuvres) if (!pris.has(w)) { pris.add(w); reste += valeur(c, w); }
  if (reste) tranches.push({ nom: `Reste du top (${liste.length - n})`, v: reste, couleur: GRIS });
  return { tranches, total };
}
// Camembert en anneau : 8 parts nommées au plus, le reste en gris, le hors-top en creux.
function camembert(cont, liste, c) {
  const { tranches, total: tout } = parts(liste, c, 8);
  const total = tranches.reduce((s, t) => s + t.v, 0) || 1;  // 100 % = le top choisi
  anneau(cont, tranches, `${pct(total / tout)} de tout`);
}
// Anneau générique : tranches [{nom, v, couleur, g?}], 100 % = leur somme.
function anneau(cont, tranches, sousCentre) {
  const total = tranches.reduce((s, t) => s + t.v, 0) || 1;
  const R = 92, r0 = 56, C = 110;
  let a = -Math.PI / 2, svg = `<svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Camembert">`;
  tranches.forEach((t, i) => {
    const da = (t.v / total) * 2 * Math.PI;
    if (da > 0.002) {
      const a1 = a + Math.min(da, 2 * Math.PI - 1e-4), g = da > Math.PI ? 1 : 0;
      const p = (rr, x) => `${C + rr * Math.cos(x)} ${C + rr * Math.sin(x)}`;
      svg += `<path d="M${p(R, a)} A${R} ${R} 0 ${g} 1 ${p(R, a1)} L${p(r0, a1)} A${r0} ${r0} 0 ${g} 0 ${p(r0, a)}Z" fill="${t.couleur}" class="part" data-i="${i}"/>`;
    }
    a += da;
  });
  svg += `<text x="${C}" y="${C + 2}" text-anchor="middle" class="centre">${etat.mesure === "ecoutes" ? nombre(total) : duree(total)}</text>
    <text x="${C}" y="${C + 20}" text-anchor="middle" class="sous-centre">${sousCentre}</text></svg>`;
  cont.innerHTML = `<div class="anneau">${svg}</div><ol class="legende une"></ol>`;
  const leg = cont.querySelector(".legende");
  tranches.forEach((t) => {
    const li = document.createElement("li");
    li.innerHTML = `<i style="background:${t.couleur}"></i><span class="nom"></span><span class="pc">${pct(t.v / total)} · ${fmtMesure(t.v)}</span>`;
    li.querySelector(".nom").textContent = t.nom;
    if (t.g) li.onclick = () => ouvrirFiche(t.g);
    leg.appendChild(li);
  });
  cont.querySelectorAll(".part").forEach((el) => { const t = tranches[+el.dataset.i]; if (t.g) el.onclick = () => ouvrirFiche(t.g); });
}
// Toute l'écoute de la période répartie selon le disque principal de chaque morceau.
function repartition(cont, c, cle) {
  const somme = new Map();
  let inconnu = 0;
  D.oeuvres.forEach((o, w) => {
    const v = valeur(c, w);
    if (!v) return;
    const d = D.disques[o[4][0]];
    const k = d ? cle(d) : null;
    if (k === null) { inconnu += v; return; }
    somme.set(k, (somme.get(k) || 0) + v);
  });
  return { somme, inconnu };
}
function camembertTypes(cont, c) {
  const { somme } = repartition(cont, c, (d) => d[3]);
  const tranches = ["A", "E", "S"].filter((k) => somme.get(k)).map((k, i) => ({ nom: { A: "Albums", E: "EP", S: "Singles" }[k], v: somme.get(k), couleur: TEINTES[i] }));
  anneau(cont, tranches, "toute mon écoute");
}
function camembertDecennies(cont, c) {
  const { somme, inconnu } = repartition(cont, c, (d) => (d[2] > 1900 ? Math.floor(d[2] / 10) * 10 : null));
  let decs = [...somme.keys()].sort((a, b) => b - a);  // de la plus récente à la plus ancienne
  const tranches = decs.slice(0, 7).map((k, i) => ({ nom: `Années ${k}`, v: somme.get(k), couleur: TEINTES[i] }));
  if (decs.length > 7) tranches.push({ nom: `Avant ${decs[6]}`, v: decs.slice(7).reduce((s, k) => s + somme.get(k), 0), couleur: GRIS });
  anneau(cont, tranches, "année connue");
  return inconnu;
}
// Calendrier : une case par jour sur 53 semaines, plus foncée quand j'ai plus écouté.
function calendrier(cont) {
  const RAMPE = SOMBRE ? ["#0e3d7e", "#1757ac", "#257de0", "#519ced", "#9dc8f7"] : ["#cce3fd", "#9dc8f7", "#519ced", "#2370cd", "#0f4a96"];
  const fin = auj(), jd = new Date(fin + "T12:00:00Z").getUTCDay();
  const debut = decale(fin, -(52 * 7 + ((jd + 6) % 7)));  // un lundi, 53 colonnes
  const par = new Map();
  for (const [date, l] of Object.entries(D.jours)) if (date >= debut) { let v = 0; for (const [w, n] of l) v += etat.mesure === "ecoutes" ? n : n * D.oeuvres[w][2]; par.set(date, v); }
  const max = Math.max(0, ...par.values());
  const L = Math.max(300, cont.clientWidth || 340), g = 18, cote = (L - g) / 53, pas = cote, c0 = cote - 1.5;
  const H = 7 * pas + 18;
  let svg = `<svg viewBox="0 0 ${L} ${H}" width="100%" role="img" aria-label="Calendrier d'écoute">`;
  ["L", "", "M", "", "V", "", ""].forEach((t, i) => { if (t) svg += `<text x="0" y="${16 + i * pas + c0 - 1}" class="axe">${t}</text>`; });
  let mois = "";
  for (let d = debut, k = 0; d <= fin; d = decale(d, 1), k++) {
    const col = Math.floor(k / 7), lig = k % 7, v = par.get(d) || 0;
    const niv = v && max ? Math.min(4, Math.floor((v / max) * 5)) : -1;
    if (d.slice(5, 7) !== mois && lig === 0) { mois = d.slice(5, 7); svg += `<text x="${g + col * pas}" y="10" class="axe">${new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}</text>`; }
    const avantSuivi = d < D.debut;
    svg += `<rect x="${g + col * pas}" y="${16 + lig * pas}" width="${c0}" height="${c0}" rx="1.5" fill="${niv < 0 ? "var(--trait)" : RAMPE[niv]}"${avantSuivi ? ' opacity=".35"' : ""} data-d="${d}" data-v="${v}" class="jour"/>`;
  }
  cont.innerHTML = svg + `</svg><div class="bulle" hidden></div><div class="echelle">Moins ${["var(--trait)", ...RAMPE].map((x) => `<i style="background:${x}"></i>`).join("")} Plus</div>`;
  const bulle = cont.querySelector(".bulle");
  cont.querySelectorAll(".jour").forEach((el) => {
    const montrer = () => {
      const d = el.dataset.d, v = +el.dataset.v;
      bulle.innerHTML = `<b>${new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</b><br>${d < D.debut ? "Avant le début du suivi" : v ? fmtMesure(v) : "Rien d'écouté"}`;
      bulle.hidden = false;
      bulle.style.left = Math.min(55, (el.getAttribute("x") / L) * 100) + "%";
    };
    el.addEventListener("mouseenter", montrer);
    el.addEventListener("click", montrer);
  });
  cont.onmouseleave = () => { bulle.hidden = true; };
}
// Évolution des rangs : place de chacun des 8 premiers du top, semaine après semaine (26 au plus).
function rangs(cont, liste) {
  const lundi = (d) => cleCase(d, "semaine");
  const semaines = [];
  for (let d = lundi(D.debut); d <= auj(); d = decale(d, 7)) semaines.push(d);
  const sem = semaines.slice(-26);
  if (sem.length < 2) { cont.innerHTML = `<p class="note vide-graphe">Il faut au moins deux semaines d'écoutes datées. Le suivi a commencé le ${dateFr(D.debut)} : premières courbes la semaine prochaine, ou tout l'historique dès l'arrivée de l'export Apple.</p>`; return; }
  const series = liste.slice(0, 8).map((g, k) => ({ g, couleur: TEINTES[k], r: [] }));
  for (const d of sem) {
    const pos = new Map();
    trier(compter(d, decale(d, 7))).slice(0, 50).forEach((x, k) => pos.set(x.type + x.id, k + 1));
    series.forEach((s) => s.r.push(pos.get(s.g.type + s.g.id) ?? null));
  }
  const MAXR = 20, L = Math.max(300, cont.clientWidth || 340), H = 230, g = 26, dr = 10, haut = 10, bas = 22;
  const x = (i) => g + ((L - g - dr) * i) / (sem.length - 1), y = (r) => haut + ((H - haut - bas) * (r - 1)) / (MAXR - 1);
  let svg = `<svg viewBox="0 0 ${L} ${H}" width="100%" role="img" aria-label="Évolution des rangs">`;
  for (const r of [1, 5, 10, 15, 20]) svg += `<line x1="${g}" x2="${L - dr}" y1="${y(r)}" y2="${y(r)}" class="grille"/><text x="${g - 6}" y="${y(r) + 4}" text-anchor="end" class="axe">${r}</text>`;
  const chaque = Math.max(1, Math.ceil(sem.length / 6));
  sem.forEach((d, i) => { if (i % chaque === 0) svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="axe">${etiquette(d, "semaine")}</text>`; });
  for (const s of series) {
    let d = "", leve = true;
    s.r.forEach((r, i) => { if (r === null || r > MAXR) { leve = true; return; } d += `${leve ? "M" : "L"}${x(i).toFixed(1)} ${y(r).toFixed(1)}`; leve = false; });
    svg += `<path d="${d}" fill="none" stroke="${s.couleur}" stroke-width="2" stroke-linejoin="round"/>`;
    s.r.forEach((r, i) => { if (r !== null && r <= MAXR) svg += `<circle cx="${x(i)}" cy="${y(r)}" r="4" fill="${s.couleur}" class="anneau-pt"><title>${echap(s.g.titre)} : ${r}e la semaine du ${dateFr(sem[i])}</title></circle>`; });
  }
  cont.innerHTML = svg + `</svg><ol class="legende"></ol>`;
  const leg = cont.querySelector(".legende");
  series.forEach((s) => {
    const li = document.createElement("li");
    li.innerHTML = `<i style="background:${s.couleur}"></i><span></span>`;
    li.querySelector("span").textContent = s.g.titre;
    li.onclick = () => ouvrirFiche(s.g);
    leg.appendChild(li);
  });
}
// Mosaïque (treemap au carré) : chaque rectangle a l'aire de sa valeur.
function mosaique(cont, liste) {
  const items = liste.slice(0, 50).map((g, k) => ({ g, v: cleTri(g), couleur: k < 8 ? TEINTES[k] : GRIS }));
  const L = Math.max(300, cont.clientWidth || 340), H = Math.round(L * 1.1);
  const somme = items.reduce((s, x) => s + x.v, 0);
  const rects = [];
  const pire = (rang, cote) => { const s = rang.reduce((a, x) => a + x.a, 0), mx = Math.max(...rang.map((x) => x.a)), mn = Math.min(...rang.map((x) => x.a)); return Math.max((cote * cote * mx) / (s * s), (s * s) / (cote * cote * mn)); };
  let x = 0, y = 0, w = L, h = H, reste = items.map((it) => ({ ...it, a: (it.v / somme) * L * H }));
  while (reste.length) {
    const cote = Math.min(w, h);
    let rang = [reste[0]], k = 1;
    while (k < reste.length && pire([...rang, reste[k]], cote) <= pire(rang, cote)) rang.push(reste[k++]);
    reste = reste.slice(k);
    const s = rang.reduce((a, it) => a + it.a, 0);
    if (w >= h) { const lw = s / h; let yy = y; for (const it of rang) { const hh = it.a / lw; rects.push({ ...it, x, y: yy, w: lw, h: hh }); yy += hh; } x += lw; w -= lw; }
    else { const lh = s / w; let xx = x; for (const it of rang) { const ww = it.a / lh; rects.push({ ...it, x: xx, y, w: ww, h: lh }); xx += ww; } y += lh; h -= lh; }
  }
  cont.innerHTML = "";
  cont.style.height = H + "px";
  cont.classList.add("mosaique");
  for (const q of rects) {
    const el = document.createElement("div");
    el.className = "tuile";
    Object.assign(el.style, { left: q.x + "px", top: q.y + "px", width: Math.max(0, q.w - 2) + "px", height: Math.max(0, q.h - 2) + "px", background: q.couleur });
    if (q.w > 54 && q.h > 30) { el.innerHTML = `<b></b><span>${principal(q.g)}</span>`; el.querySelector("b").textContent = q.g.titre; }
    el.title = `${q.g.titre} : ${principal(q.g)}`;
    el.onclick = () => ouvrirFiche(q.g);
    cont.appendChild(el);
  }
}
// Concentration : part cumulée de mon écoute couverte par les N premiers (échelle logarithmique).
function concentration(cont, c) {
  const tous = trier(c);
  let total = 0;
  D.oeuvres.forEach((_, w) => { total += valeur(c, w); });
  const pris = new Set();
  let cumul = 0;
  const pts = tous.map((g) => { for (const w of g.oeuvres) if (!pris.has(w)) { pris.add(w); cumul += valeur(c, w); } return cumul / total; });
  if (!pts.length) { cont.innerHTML = `<p class="note">Rien à afficher.</p>`; return; }
  const L = Math.max(300, cont.clientWidth || 340), H = 210, g = 40, bas = 22, haut = 10, dr = 8;
  const N = pts.length, lx = (n) => g + ((L - g - dr) * Math.log10(n)) / Math.max(1, Math.log10(N));
  const y = (v) => haut + (H - haut - bas) * (1 - v);
  let svg = `<svg viewBox="0 0 ${L} ${H}" width="100%" role="img" aria-label="Courbe de concentration">`;
  for (const f of [0, 0.5, 1]) svg += `<line x1="${g}" x2="${L - dr}" y1="${y(f)}" y2="${y(f)}" class="grille"/><text x="${g - 6}" y="${y(f) + 4}" text-anchor="end" class="axe">${f * 100} %</text>`;
  let d = "";
  const pas = Math.max(1, Math.floor(N / 400));
  for (let i = 0; i < N; i += pas) d += `${i ? "L" : "M"}${lx(i + 1).toFixed(1)} ${y(pts[i]).toFixed(1)}`;
  d += `L${lx(N).toFixed(1)} ${y(pts[N - 1]).toFixed(1)}`;
  svg += `<path d="${d}" fill="none" stroke="${TEINTES[0]}" stroke-width="2"/>`;
  const reperes = [1, 10, 100, 1000, 10000].filter((n) => n <= N);
  for (const n of reperes) {
    svg += `<line x1="${lx(n)}" x2="${lx(n)}" y1="${y(0)}" y2="${y(0) + 4}" class="grille"/><text x="${lx(n)}" y="${H - 6}" text-anchor="middle" class="axe">${n === 1 ? "1er" : "top " + nombre(n)}</text>`;
    svg += `<circle cx="${lx(n)}" cy="${y(pts[n - 1])}" r="4.5" fill="${TEINTES[0]}" class="anneau-pt"/>`;
  }
  cont.innerHTML = svg + "</svg>";
  const quoi = { morceaux: "morceaux", albums: "disques", artistes: "artistes" }[etat.vue];
  const ol = document.createElement("ol");
  ol.className = "legende une";
  for (const n of reperes.filter((n) => n > 1)) ol.insertAdjacentHTML("beforeend", `<li><span class="nom">Mes ${nombre(n)} premiers ${quoi}</span><span class="pc">${pct(pts[n - 1])} de mon écoute</span></li>`);
  const moitie = pts.findIndex((p) => p >= 0.5) + 1;
  if (moitie) ol.insertAdjacentHTML("afterbegin", `<li><span class="nom">La moitié de mon écoute tient en</span><span class="pc">${nombre(moitie)} ${quoi}</span></li>`);
  cont.appendChild(ol);
}
function barres(cont, { cles, val }, series, grain, parts) {
  const L = Math.max(300, cont.clientWidth || 340), H = 200, g = 46, bas = 22, haut = 8;
  const n = cles.length;
  if (!n) { cont.innerHTML = `<p class="note">Rien à afficher.</p>`; return; }
  const tot = cles.map((_, i) => series.reduce((s, _, k) => s + val[k][i], 0));
  const max = parts ? 1 : Math.max(etat.mesure === "ecoutes" ? 1 : 60, ...tot);
  const pas = (L - g) / n, larg = Math.min(28, Math.max(3, pas * 0.68));
  const y = (v) => haut + (H - haut - bas) * (1 - v / max);
  const fmt = (v) => (parts ? Math.round(v * 100) + " %" : etat.mesure === "ecoutes" ? nombre(v) : duree(v));
  let svg = `<svg viewBox="0 0 ${L} ${H}" width="100%" role="img" aria-label="Graphique en barres">`;
  for (const f of [0, 0.5, 1]) {
    svg += `<line x1="${g}" x2="${L}" y1="${y(max * f)}" y2="${y(max * f)}" class="grille"/>`;
    svg += `<text x="${g - 6}" y="${y(max * f) + 4}" text-anchor="end" class="axe">${fmt(max * f)}</text>`;
  }
  const chaque = Math.max(1, Math.ceil(n / Math.floor((L - g) / 46)));
  cles.forEach((k, i) => {
    const x = g + i * pas + (pas - larg) / 2;
    let cumul = 0;
    series.forEach((s, j) => {
      let v = val[j][i];
      if (parts) v = tot[i] ? v / tot[i] : 0;
      if (!v) return;
      const y0 = y(cumul), y1 = y(cumul + v);
      const hgt = Math.max(0.5, y0 - y1 - (cumul ? 2 : 0));  // 2 px d'écart entre segments
      svg += `<rect x="${x}" y="${y1}" width="${larg}" height="${hgt}" rx="${Math.min(3, larg / 3)}" fill="${s.couleur}"/>`;
      cumul += v;
    });
    svg += `<rect x="${g + i * pas}" y="0" width="${pas}" height="${H - bas}" fill="transparent" data-i="${i}" class="cible"/>`;
    if (i % chaque === 0) svg += `<text x="${x + larg / 2}" y="${H - 6}" text-anchor="middle" class="axe">${etiquette(k, grain)}</text>`;
  });
  cont.innerHTML = svg + "</svg><div class='bulle' hidden></div>";
  const bulle = cont.querySelector(".bulle");
  cont.querySelectorAll(".cible").forEach((r) => {
    const montrer = () => {
      const i = +r.dataset.i;
      const lignes = series.map((s, j) => [s, val[j][i]]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 6);
      const tete = grain === "semaine" ? "Semaine du " + dateFr(cles[i]) : grain === "sortie" ? "Sorti en " + cles[i]
        : grain === "ajout" ? "Ajouté en " + cles[i] : etiquette(cles[i], grain);
      bulle.innerHTML = `<b>${tete}</b>` +
        (lignes.length ? lignes.map(([s, v]) => `<br><i style="background:${s.couleur}"></i>${echap(s.nom)} : ${fmt(parts ? v / tot[i] : v)}`).join("") : "<br>Rien d'écouté");
      bulle.hidden = false;
      bulle.style.left = Math.min(55, Math.max(0, ((g + i * pas - 60) / L) * 100)) + "%";
    };
    r.addEventListener("mouseenter", montrer);
    r.addEventListener("click", montrer);
  });
  cont.onmouseleave = () => { bulle.hidden = true; };
}
function rendreGraphique(b, liste, c) {
  const zone = $("#graphique");
  const quoi0 = { morceaux: "morceaux", albums: "disques", artistes: "artistes" }[etat.vue];
  const mesure0 = etat.mesure === "ecoutes" ? "écoutes" : "temps d'écoute";
  const quand = b.debut ? { 7: "sur 7 jours", 30: "sur 30 jours", annee: "cette année" }[etat.periode] : "depuis toujours";
  if (etat.grain === "camembert") {
    zone.innerHTML = `<h3>Top ${liste.length} ${quoi0} : partage de mon ${mesure0} ${quand}</h3><div class="forme"></div>
      <p class="note">100 % = le top ${liste.length} choisi ; au centre, son poids dans toute mon écoute. Un morceau partagé (featuring, single repris sur un album) compte pour le mieux classé.</p>`;
    camembert(zone.querySelector(".forme"), liste, c);
    return;
  }
  if (etat.grain === "types" || etat.grain === "decennies") {
    const t = etat.grain === "types";
    zone.innerHTML = `<h3>Mon ${mesure0} ${quand} par ${t ? "type de disque" : "décennie de sortie"}</h3><div class="forme"></div><p class="note"></p>`;
    const inconnu = t ? camembertTypes(zone.querySelector(".forme"), c) : camembertDecennies(zone.querySelector(".forme"), c);
    zone.querySelector(".note").textContent = "Chaque morceau compte une fois, pour son disque principal (l'album d'origine s'il est dans ma bibliothèque)."
      + (inconnu ? ` Sans année de sortie : ${fmtMesure(inconnu)}.` : "") + " Toute mon écoute, sans tenir compte de la vue ni du top.";
    return;
  }
  if (etat.grain === "calendrier") {
    zone.innerHTML = `<h3>Calendrier : mon ${mesure0} jour par jour</h3><div class="forme trace"></div>
      <p class="note">Toute mon écoute sur les 12 derniers mois. Les jours d'avant le ${dateFr(D.debut)} (début du suivi) sont pâlis : l'export Apple les remplira.</p>`;
    calendrier(zone.querySelector(".forme"));
    return;
  }
  if (etat.grain === "rangs") {
    zone.innerHTML = `<h3>Évolution des rangs : top ${Math.min(8, liste.length)} ${quoi0}, par semaine</h3><div class="forme trace"></div>
      <p class="note">Place de chacun dans le classement de la semaine (20 premières places). Une courbe interrompue = sorti du top 20 cette semaine-là.</p>`;
    rangs(zone.querySelector(".forme"), liste);
    return;
  }
  if (etat.grain === "mosaique") {
    zone.innerHTML = `<h3>Mosaïque du top ${Math.min(50, liste.length)} ${quoi0} : ${mesure0} ${quand}</h3><div class="forme"></div>
      <p class="note">La surface de chaque case est proportionnelle à sa valeur. Touche une case pour la fiche.</p>`;
    mosaique(zone.querySelector(".forme"), liste);
    return;
  }
  if (etat.grain === "concentration") {
    zone.innerHTML = `<h3>Concentration de mon ${mesure0} ${quand}, par ${quoi0}</h3><div class="forme trace"></div>
      <p class="note">Part cumulée de l'écoute couverte par les N premiers du classement (sans tenir compte du filtre Top).</p>`;
    concentration(zone.querySelector(".forme"), c);
    return;
  }
  if (etat.grain === "classement") {
    const n = Math.min(liste.length, 25);
    zone.innerHTML = `<h3>Top ${n} ${quoi0} : ${etat.mesure === "ecoutes" ? "écoutes" : "temps d'écoute"}${b.debut ? "" : " depuis toujours"}</h3><div class="hbarres"></div>
      ${liste.length > 25 ? `<p class="note">Les 25 premiers du top ${liste.length}. Touche une barre pour la fiche.</p>` : ""}`;
    classement(zone.querySelector(".hbarres"), liste.slice(0, 25));
    return;
  }
  const debut = b.debut && b.debut > D.debut ? b.debut : D.debut;
  let series;
  if (etat.graphe === "total") {
    series = [{ nom: "Tout", ws: new Set(D.oeuvres.map((_, w) => w)), couleur: TEINTES[0] }];
  } else {
    series = liste.slice(0, 8).map((g, k) => ({ nom: g.titre, ws: new Set(g.oeuvres), couleur: TEINTES[k], g }));
    if (liste.length > 8) {
      const reste = new Set();
      liste.slice(8).forEach((g) => g.oeuvres.forEach((w) => reste.add(w)));
      series.push({ nom: `Reste du top (${liste.length - 8})`, ws: reste, couleur: GRIS });
    }
  }
  const quoi = { morceaux: "morceaux", albums: "disques", artistes: "artistes" }[etat.vue];
  const titre = etat.graphe === "total" ? "Tout mon temps d'écoute" : `Top ${liste.length} ${quoi}`;
  const mesure = etat.mesure === "ecoutes" ? "écoutes" : "temps d'écoute";
  zone.innerHTML = `<h3>${titre} : ${etat.graphe === "parts" ? "part du " + mesure : mesure} par ${AXES[etat.grain]}</h3>
    <div class="trace"></div><p class="note">Écoutes datées depuis le ${dateFr(D.debut)}. Touche une barre pour le détail.</p><ol class="legende"></ol>`;
  const date = DATES.includes(etat.grain);
  const donnees = date ? agreger(debut, series, etat.grain) : agregerAnnees(series, etat.grain, c);
  if (!date) {
    zone.querySelector(".note").textContent = etat.grain === "ajout"
      ? "Chaque écoute est rangée à l'année où le morceau est entré dans ma bibliothèque. Avril 2017 regroupe tout ce qui était là avant (passage à Apple Music)."
      : "Chaque écoute est rangée à l'année de sortie du disque principal du morceau.";
  } else if (D.debut >= auj()) {
    zone.querySelector(".note").textContent = `Pas encore d'écoutes datées : le suivi jour par jour a commencé le ${dateFr(D.debut)}. En attendant, essaie « Par année de sortie » ou « Par année d'ajout ».`;
  }
  barres(zone.querySelector(".trace"), donnees, series, etat.grain, etat.graphe === "parts");
  if (etat.graphe !== "total") {
    const leg = zone.querySelector(".legende");
    series.forEach((s) => {
      const li = document.createElement("li");
      li.innerHTML = `<i style="background:${s.couleur}"></i><span></span>`;
      li.querySelector("span").textContent = s.nom;
      if (s.g) li.onclick = () => ouvrirFiche(s.g);
      leg.appendChild(li);
    });
  }
}

// ---------------------------------------------------------------- fiches
let ficheVue = "morceaux";  // fiche d'artiste : top morceaux ou top albums
function fermerFiche() {
  $("#fiche").hidden = true;
  document.documentElement.classList.remove("fiche-ouverte");
  const boite = $(".fiche-boite");
  boite.style.transition = "none";
  boite.style.transform = "";
}
// Glisser la fiche vers le bas (depuis son haut) la ferme.
function gesteFermeture() {
  const boite = $(".fiche-boite");
  let y0 = null, dy = 0, t0 = 0;
  boite.addEventListener("touchstart", (e) => {
    y0 = boite.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    dy = 0; t0 = Date.now();
  }, { passive: true });
  boite.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { boite.style.transform = ""; if (dy < -5) y0 = null; return; }  // vers le haut : défilement normal
    e.preventDefault();
    boite.style.transition = "none";
    boite.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  boite.addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    boite.style.transition = "";
    const vite = dy / Math.max(1, Date.now() - t0) > 0.6;
    if (dy > 110 || (dy > 40 && vite)) {
      boite.style.transform = "translateY(100%)";
      setTimeout(fermerFiche, 220);
    } else boite.style.transform = "";
  });
}
function ouvrirFiche(g) {
  const c = compter(bornes().debut, null);
  $(".fiche-boite").scrollTop = 0;
  $(".fiche-boite").style.transform = "";
  $("#fiche-choix").hidden = g.type !== "a";
  $("#fiche-img").innerHTML = "";
  $("#fiche-img").appendChild(vignette(g.image, g.titre, g.rond));
  $("#fiche-titre").textContent = g.titre;
  const ol = $("#fiche-liste");
  ol.innerHTML = "";
  const versions = $("#fiche-versions");
  versions.innerHTML = "";
  let sous = g.sous, note = "";
  if (g.type === "m") {
    const o = D.oeuvres[g.id];
    sous = o[1].map((a) => D.artistes[a][0]).join(", ");
    note = `${minutes(o[2])} · ${nombre(o[3])} écoutes depuis toujours${o[5] ? " · dernière le " + dateFr(o[5]) : ""}`;
    $("#fiche-sous-titre").textContent = "Présent sur";
    o[4].forEach((k) => {
      const d = D.disques[k];
      ol.appendChild(ligne("", { type: "d", id: k, oeuvres: d[7], n: c[g.id], t: c[g.id] * o[2], titre: d[0],
        sous: `${GENRES[d[3]]}${d[6] ? " deluxe" : ""}${d[2] ? " · " + d[2] : ""}`, image: d[4] }, 0));
    });
    for (const w of o[8] || []) {  // même titre, autre enregistrement : compté à part
      if (D.garde && !D.garde[w]) continue;
      const v = D.oeuvres[w], dq = D.disques[v[4][0]];
      versions.appendChild(ligne("", { type: "m", id: w, oeuvres: [w], n: c[w], t: c[w] * v[2], titre: v[0],
        sous: `${minutes(v[2])}${dq ? " · " + dq[0] : ""}`, image: dq ? dq[4] : "" }, 0));
    }
  } else if (g.type === "a" && ficheVue === "albums") {
    // Disques où l'artiste est artiste de l'album, seul ou en collaboration (« Justice & Tame
    // Impala »), classés comme l'onglet Albums.
    const nom = norm(g.titre);
    const items = [];
    D.disques.forEach((d, k) => {
      if (d[3] === "X" || !d[7].length || !(d[8] ? d[8].includes(g.id) : norm(d[1]) === nom)) return;
      let n = 0, t = 0;
      for (const w of d[7]) { n += c[w]; t += c[w] * D.oeuvres[w][2]; }
      if (n) items.push({ type: "d", id: k, oeuvres: d[7], n, t, titre: d[0], sous: `${GENRES[d[3]]}${d[2] ? " · " + d[2] : ""}`, image: d[4] });
    });
    items.sort((a, b) => cleTri(b) - cleTri(a) || b.n - a.n);
    const max = items.length ? cleTri(items[0]) : 0;
    items.forEach((x, k) => ol.appendChild(ligne(k + 1, x, max)));
    if (!items.length) ol.innerHTML = `<li class="vide">Aucun disque à son nom sur cette période.</li>`;
    note = `${duree(g.t)} · ${nombre(g.n)} écoutes`;
    $("#fiche-sous-titre").textContent = "Disques";
  } else {
    const items = g.oeuvres.map((w) => {
      const o = D.oeuvres[w], dq = D.disques[o[4][0]];
      return { type: "m", id: w, oeuvres: [w], n: c[w], t: c[w] * o[2], titre: o[0],
        sous: [g.type === "d" ? o[1].map((a) => D.artistes[a][0]).join(", ") : "", dureeVersion(o).slice(3), g.type !== "d" && dq ? dq[0] : ""].filter(Boolean).join(" · "), image: dq ? dq[4] : "" };
    }).sort((a, b) => cleTri(b) - cleTri(a) || b.n - a.n);
    const max = items.length ? cleTri(items[0]) : 0;
    items.forEach((x, k) => ol.appendChild(ligne(k + 1, x, max)));
    note = `${duree(g.t)} · ${nombre(g.n)} écoutes · en moyenne ${duree(g.t / g.oeuvres.length)} et ${nombreCourt(g.n / g.oeuvres.length)} écoutes par morceau`;
    if (g.type === "d" && D.disques[g.id][6] === BEST) note += " · best of : seuls les morceaux absents de mes albums et EP comptent ici";
    else if (g.type === "d" && D.disques[g.id][6]) note += ` · édition prolongée : seuls les morceaux absents de « ${D.disques[g.id][6]} » comptent ici`;
    $("#fiche-sous-titre").textContent = "Morceaux";
  }
  if (etat.etoile && g.type !== "m") note += " · morceaux étoilés seulement";
  $("#fiche-versions-titre").hidden = !versions.children.length;
  $("#fiche-sous").textContent = sous;
  $("#fiche-note").textContent = note;
  $("#fiche").hidden = false;
  document.documentElement.classList.add("fiche-ouverte");
  document.querySelectorAll("#fiche-choix button").forEach((b) => {
    b.classList.toggle("actif", b.dataset.fv === ficheVue);
    b.onclick = () => { ficheVue = b.dataset.fv; ouvrirFiche(g); };
  });
}

function demarrer() {
  document.querySelectorAll(BOUTONS).forEach((b) => {
    b.onclick = () => {
      const [k, v] = Object.entries(b.dataset)[0];
      etat[CLES[k]] = v;
      if (!"uat".includes(k)) window.scrollTo(0, 0);
      rendre();
    };
  });
  $("#top").onchange = (e) => { etat.top = e.target.value; rendre(); };
  $("#axe").onchange = (e) => { etat.grain = e.target.value; rendre(); };
  $("#etoile").onclick = () => { etat.etoile = !etat.etoile; choisirDonnees(); window.scrollTo(0, 0); rendre(); };
  let t;
  $("#filtre").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { etat.filtre = e.target.value.trim(); rendre(); }, 150); };
  $("#fermer").onclick = fermerFiche;
  $("#fiche").onclick = (e) => { if (e.target.id === "fiche") fermerFiche(); };
  gesteFermeture();
  fetch("data.json?t=" + Date.now()).then((r) => r.json()).then((d) => {
    TOUT = preparer(d);
    if (!d.oeuvres.some((o) => o[7] === 1)) { etat.etoile = false; $("#etoile").hidden = true; }  // données sans étoiles
    choisirDonnees();
    rendre();
  }).catch((e) => { console.error(e); $("#liste").innerHTML = `<li class="vide">Impossible de charger les données.</li>`; });
}
demarrer();
