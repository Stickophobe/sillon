"use strict";
// Statistiques d'écoute : les données viennent de data.json, produit sur le Mac par construire.py.
// Morceau : [titre, artiste, album, durée (s), écoutes totales, dont écoutes venues d'un single]
// Album : [nom, artiste, année]

const etat = { vue: "morceaux", periode: "tout", mesure: "ecoutes", filtre: "" };
let D = null;
const MAX = 200;
const $ = (s) => document.querySelector(s);

function iso(d) { return d.toISOString().slice(0, 10); }
function dateFr(s) { const [a, m, j] = s.split("-"); return `${j}/${m}/${a}`; }
function duree(s) {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  if (h >= 24) return `${h.toLocaleString("fr-FR")} h`;
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}
function nombre(n) { return n.toLocaleString("fr-FR"); }
function norm(s) { return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }

function debutPeriode() {
  const auj = new Date();
  if (etat.periode === "7") return iso(new Date(auj - 6 * 864e5));
  if (etat.periode === "30") return iso(new Date(auj - 29 * 864e5));
  if (etat.periode === "annee") return `${auj.getFullYear()}-01-01`;
  return null;
}

// Écoutes par morceau sur la période choisie.
function ecoutesParMorceau() {
  const debut = debutPeriode();
  if (!debut) return D.morceaux.map((m) => m[4]);
  const c = new Float64Array(D.morceaux.length);
  for (const [date, liste] of Object.entries(D.jours)) {
    if (date < debut) continue;
    for (const [i, n] of liste) c[i] += n;
  }
  return Array.from(c);
}

function valeur(i, n) { return etat.mesure === "duree" ? n * D.morceaux[i][3] : n; }
function affiche(v) { return etat.mesure === "duree" ? duree(v) : nombre(v); }

function classement() {
  const c = ecoutesParMorceau();
  const groupes = new Map();
  c.forEach((n, i) => {
    if (!n) return;
    const m = D.morceaux[i];
    const cle = etat.vue === "morceaux" ? i : etat.vue === "albums" ? m[2] : m[1];
    const g = groupes.get(cle) || { cle, v: 0, n: 0, morceaux: [] };
    g.v += valeur(i, n); g.n += n; g.morceaux.push([i, n]);
    groupes.set(cle, g);
  });
  let liste = [...groupes.values()];
  for (const g of liste) {
    if (etat.vue === "morceaux") {
      const m = D.morceaux[g.cle];
      g.titre = m[0]; g.sous = `${D.artistes[m[1]]} · ${D.albums[m[2]][0]}`;
      if (etat.periode === "tout" && m[5]) g.sous += ` · dont ${nombre(m[5])} via le single`;
    } else if (etat.vue === "albums") {
      const a = D.albums[g.cle];
      g.titre = a[0]; g.sous = `${D.artistes[a[1]]}${a[2] ? " · " + a[2] : ""} · ${g.morceaux.length} morceau${g.morceaux.length > 1 ? "x" : ""}`;
    } else {
      g.titre = D.artistes[g.cle]; g.sous = `${g.morceaux.length} morceau${g.morceaux.length > 1 ? "x" : ""}`;
    }
  }
  if (etat.filtre) {
    const mots = norm(etat.filtre).split(/\s+/);
    liste = liste.filter((g) => { const t = norm(g.titre + " " + g.sous); return mots.every((m) => t.includes(m)); });
  }
  return liste.sort((a, b) => b.v - a.v);
}

function ligne(rang, titre, sous, v, n, max, cliquable) {
  const li = document.createElement("li");
  li.className = "el" + (cliquable ? " cliquable" : "");
  const pct = max ? Math.max(2, (v / max) * 100) : 0;
  const sec = etat.mesure === "duree" ? `<small>${nombre(n)} écoutes</small>` : "";
  li.innerHTML = `<span class="rang">${rang}</span><span class="barre" style="width:calc((100% - 52px) * ${pct / 100})"></span>
    <span class="txt"><div class="t"></div><div class="s"></div></span><span class="v">${affiche(v)}${sec}</span>`;
  li.querySelector(".t").textContent = titre;
  li.querySelector(".s").textContent = sous;
  return li;
}

function rendre() {
  const liste = classement();
  const ol = $("#liste");
  ol.innerHTML = "";
  const max = liste.length ? liste[0].v : 0;
  liste.slice(0, MAX).forEach((g, k) => {
    const li = ligne(k + 1, g.titre, g.sous, g.v, g.n, max, etat.vue !== "morceaux");
    if (etat.vue !== "morceaux") li.onclick = () => ouvrirFiche(g);
    ol.appendChild(li);
  });
  const debut = debutPeriode();
  if (!liste.length) {
    ol.innerHTML = `<li class="vide">${debut ? "Aucune écoute constatée sur cette période pour l'instant." : "Aucun résultat."}</li>`;
  }
  const total = liste.reduce((s, g) => s + g.v, 0);
  let info = `${affiche(total)}${etat.mesure === "duree" ? "" : " écoutes"} · mis à jour le ${dateFr(D.genere.slice(0, 10))} à ${D.genere.slice(11, 16)}`;
  if (debut && debut < D.debut) info += ` · suivi jour par jour depuis le ${dateFr(D.debut)} seulement`;
  $("#info").textContent = info;
}

function ouvrirFiche(g) {
  $("#fiche-titre").textContent = g.titre;
  $("#fiche-sous").textContent = `${g.sous} · ${affiche(g.v)}`;
  const ol = $("#fiche-liste");
  ol.innerHTML = "";
  const items = g.morceaux.map(([i, n]) => ({ i, n, v: valeur(i, n) })).sort((a, b) => b.v - a.v);
  const max = items.length ? items[0].v : 0;
  items.forEach((x, k) => {
    const m = D.morceaux[x.i];
    let sous = etat.vue === "albums" ? D.artistes[m[1]] : D.albums[m[2]][0];
    if (etat.periode === "tout" && m[5]) sous += ` · dont ${nombre(m[5])} via le single`;
    ol.appendChild(ligne(k + 1, m[0], sous, x.v, x.n, max, false));
  });
  $("#fiche").hidden = false;
}

function brancher(sel, cle, attr) {
  document.querySelectorAll(`${sel} button`).forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll(`${sel} button`).forEach((x) => x.classList.toggle("actif", x === b));
      etat[cle] = b.dataset[attr];
      window.scrollTo(0, 0);
      rendre();
    };
  });
}

async function demarrer() {
  brancher("#vues", "vue", "v");
  brancher("#periodes", "periode", "p");
  brancher("#mesures", "mesure", "m");
  let t;
  $("#filtre").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { etat.filtre = e.target.value.trim(); rendre(); }, 150); };
  $("#fermer").onclick = () => { $("#fiche").hidden = true; };
  $("#fiche").onclick = (e) => { if (e.target.id === "fiche") $("#fiche").hidden = true; };
  try {
    D = await (await fetch("data.json?t=" + Date.now())).json();
    rendre();
  } catch (e) {
    $("#liste").innerHTML = `<li class="vide">Impossible de charger les données.</li>`;
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
}
demarrer();
