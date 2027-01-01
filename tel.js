// LAFUZ sur téléphone : lit les pronos chiffrés, les ouvre avec le code, et suit les scores en direct (ESPN).
"use strict";
(() => {
const APPLI = document.documentElement.dataset.appli, FICHIER = "../donnees/" + APPLI + ".json", CLE = "lafuz-cle";
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/", octets = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
let cle = null, donnees = null, dernier = 0, occupe = false;
const json = async (url, options) => { const r = await fetch(url, options); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); };

// --- Code secret : jamais envoyé, il sert seulement à ouvrir les pronos ici ---
async function cleDuCode(code, coffre) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: octets(coffre.sel), iterations: coffre.tours }, base, 256));
}
async function ouvrir(brute, coffre) {
  const k = await crypto.subtle.importKey("raw", brute, "AES-GCM", false, ["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: octets(coffre.iv) }, k, octets(coffre.texte))));
}
const coffreActuel = () => json(FICHIER, { cache: "no-store" });
function demanderCode() {
  document.body.classList.add("ferme");
  document.querySelector("#maj").textContent = "";
  document.querySelector("#vue").innerHTML = `<form class="carte code"><img src="icone3-192.png" alt="" width="96" height="96"><h1>Ton code secret</h1>
    <p class="sous">Les 12 chiffres, à taper une seule fois.</p><label class="cache" for="code">Code secret</label>
    <input id="code" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="0000 0000 0000"><p class="faux" role="alert"></p><button>Ouvrir</button></form>`;
  const f = document.querySelector(".code"), champ = f.querySelector("input"), faux = f.querySelector(".faux"), bouton = f.querySelector("button");
  champ.addEventListener("input", () => { champ.value = champ.value.replace(/\D/g, "").slice(0, 12).replace(/(\d{4})(?=\d)/g, "$1 "); faux.textContent = ""; });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const code = champ.value.replace(/\D/g, "");
    if (code.length !== 12) { faux.textContent = "Il faut 12 chiffres."; return; }
    bouton.disabled = true; bouton.textContent = "J'ouvre…";
    let coffre;
    try { coffre = await coffreActuel(); } catch { faux.textContent = "Pas de connexion. Réessaie."; }
    if (coffre) try {
      const brute = await cleDuCode(code, coffre), d = await ouvrir(brute, coffre);
      cle = brute; localStorage.setItem(CLE, btoa(String.fromCharCode(...brute)));
      document.body.classList.remove("ferme"); recevoirDonnees(d); direct(); preparerNotifs(); return;
    } catch { faux.textContent = "Ce n'est pas le bon code."; }
    bouton.disabled = false; bouton.textContent = "Ouvrir"; champ.focus();
  });
}

// --- Données ---
function montrer(erreur = null) { window.DONNEES = { ...donnees, releve: new Date(dernier).toISOString(), erreur }; window.recevoir(); }
function recevoirDonnees(d) {
  // les scores déjà lus en direct restent tant que le bot n'a pas le match terminé
  const vifs = donnees?.scores; donnees = d; donnees.scores ??= {};
  if (vifs) for (const [j, s] of Object.entries(vifs)) donnees.scores[j] = donnees.scores[j]?.fini ? donnees.scores[j] : s;
  dernier = Date.now(); montrer();
}
async function relire() {
  let coffre;
  try { coffre = await coffreActuel(); } catch { if (donnees) montrer("connexion"); else document.querySelector("#vue").innerHTML = '<div class="carte vide"><h2>Pas de connexion</h2>Tes pronos s\'afficheront dès que tu auras du réseau.</div>'; return; }
  try { recevoirDonnees(await ouvrir(cle, coffre)); } catch { localStorage.removeItem(CLE); cle = null; zone.hidden = true; demanderCode(); }
}

// --- Scores en direct ---
const jourLocal = (d, zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(d);
const uni = t => t.normalize("NFD").replace(/[^A-Za-z ]/g, "").toLowerCase().trim();
async function directFoot() {
  const auj = jourLocal(new Date(), "Europe/Paris"), groupes = new Map();
  for (const p of donnees.foot.paris) if (p.statut === "en_attente" && p.jour <= auj && Date.now() > new Date(p.debut)) groupes.set(p.jour + p.ligue, p);
  for (const { jour, ligue } of groupes.values()) {
    const ancien = (donnees.scores[jour]?.matchs || []).filter(m => m.ligue !== ligue);
    const neufs = (await json(`${ESPN}soccer/${ligue}/scoreboard?dates=${jour.replaceAll("-", "")}`)).events.map(e => {
      const c = e.competitions[0], cote = k => +c.competitors.find(x => x.homeAway === k).score || 0;
      return { id: e.id, ligue, etat: c.status.type.state, statut: c.status.type.name, minute: c.status.displayClock, sd: cote("home"), se: cote("away") };
    });
    donnees.scores[jour] = { matchs: [...ancien, ...neufs] };
  }
}
const SIGLES = { LA: "LAK", NJ: "NJD", SJ: "SJS", TB: "TBL", UTAH: "UTA" }, resumes = new Map();
async function directNhl() {
  for (const [jour, s] of Object.entries(donnees.scores)) {
    const enCours = s.matchs.filter(m => !["OFF", "FINAL"].includes(m.etat));
    if (!enCours.some(m => Date.now() > new Date(m.debut))) continue;
    const choix = donnees.nhl.paris.filter(p => p.soiree === jour).flatMap(p => p.selections.flatMap(x => [x, x.alternative])).filter(x => x?.joueur_id);
    const evts = (await json(`${ESPN}hockey/nhl/scoreboard?dates=${jour.replaceAll("-", "")}`)).events;
    await Promise.all(evts.map(async e => {
      const c = e.competitions[0], eq = k => c.competitors.find(x => x.homeAway === k), sigle = k => SIGLES[eq(k).team.abbreviation] || eq(k).team.abbreviation;
      const m = enCours.find(x => x.dom === sigle("home") && x.ext === sigle("away")), t = c.status.type;
      if (!m || t.state === "pre" || !["in", "post"].includes(t.state) || t.state === "post" && !t.completed) return;
      const sd = +eq("home").score, se = +eq("away").score, empreinte = `${sd}-${se}-${t.state}-${c.status.period}`;
      if (resumes.get(e.id)?.empreinte !== empreinte && choix.some(x => x.match === m.id)) {   // le détail des buts n'est relu que si le match a bougé
        const joueurs = {}, plays = (await json(`${ESPN}hockey/nhl/summary?event=${e.id}`)).plays || [];
        for (const b of plays) if (b.scoringPlay && b.period.displayValue !== "SO") for (const q of b.participants || []) {
          if (q.type !== "scorer" && q.type !== "assister") continue;
          const n = uni(q.athlete.displayName), siens = choix.filter(x => x.match === m.id);
          const x = siens.find(x => uni(x.nom) === n) || siens.find(x => { const a = uni(x.nom).split(" "), b = n.split(" "); return a[0][0] === b[0][0] && a.slice(1).join(" ") === b.slice(1).join(" "); });
          if (x) { const j = joueurs[x.joueur_id] ??= [0, 0]; if (q.type === "scorer") j[0]++; j[1]++; }
        }
        resumes.set(e.id, { empreinte, joueurs });
      }
      Object.assign(m, { sd, se, periode: c.status.period, pause: /END_PERIOD|INTERMISSION/.test(t.name), etat: t.state === "post" ? "FINAL" : "LIVE", fin: t.altDetail || "REG", joueurs: resumes.get(e.id)?.joueurs || m.joueurs || {} });
    }));
  }
}
async function direct() {
  if (!donnees || occupe) return;
  occupe = true;
  try { await (APPLI === "nhl" ? directNhl() : directFoot()); montrer(); } catch (e) { console.warn(e); } finally { occupe = false; }
}

// --- Notifications : le programme lafuz-notifs (Cloudflare) surveille les scores et prévient ce téléphone ---
const NOTIFS = "https://lafuz-notifs.lafuz-applis.workers.dev", zone = document.createElement("section"), ACTIF = "lafuz-notifs-" + APPLI;
let preuve = null;
async function serveur(chemin, abo) {
  preuve ??= btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...cle, ...new TextEncoder().encode("lafuz-notifs")]))))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  return json(NOTIFS + chemin, { method: abo ? "POST" : "GET", headers: { Authorization: "Bearer " + preuve, ...(abo && { "Content-Type": "application/json" }) }, body: abo && JSON.stringify({ appli: APPLI, abo }) });
}
const abonnement = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
async function abonner() {
  const r = await navigator.serviceWorker.ready, { cle: publique } = await serveur("/cle"), attendue = octets(publique.replaceAll("-", "+").replaceAll("_", "/"));
  let a = await r.pushManager.getSubscription();
  if (a && a.options.applicationServerKey && String(new Uint8Array(a.options.applicationServerKey)) !== String(attendue)) { await a.unsubscribe(); a = null; }
  a ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: attendue });
  await serveur("/abonner", a.toJSON());
}
function dessinerNotifs(message = "") {
  const possible = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, actif = possible && Notification.permission === "granted" && localStorage.getItem(ACTIF);
  zone.className = "notifs"; zone.hidden = false;
  const place = document.querySelector(actif ? "#maj" : "#vue"); if (zone.nextElementSibling !== place) place.before(zone);   // en haut tant que ce n'est pas activé, puis tout en bas
  zone.innerHTML = !possible ? "<p>Pour recevoir les notifications, ouvre l'appli depuis son icône sur l'écran d'accueil.</p>"
    : Notification.permission === "denied" ? "<p>Les notifications sont bloquées. Autorise-les dans les réglages de ton téléphone, puis rouvre l'appli.</p>"
    : actif ? '<p>🔔 Notifications activées</p><div><button data-n="/essai">Faire un essai</button><button data-n="/arreter">Arrêter</button></div>'
    : '<button class="grand" data-n="/abonner">🔔 Activer les notifications</button><p>Pronos prêts, buts, et gagné ou perdu.</p>';
  if (message) { const p = document.createElement("p"); p.setAttribute("role", "status"); p.textContent = message; zone.append(p); }
}
zone.addEventListener("click", async e => {
  const b = e.target.closest("[data-n]"); if (!b) return;
  zone.querySelectorAll("button").forEach(x => x.disabled = true);
  try {
    if (b.dataset.n === "/abonner") {
      if (await Notification.requestPermission() !== "granted") return dessinerNotifs("Notifications refusées.");
      await abonner(); localStorage.setItem(ACTIF, "1"); dessinerNotifs("C'est bon, un essai arrive.");
    } else {
      const a = await abonnement();
      if (b.dataset.n === "/arreter") { if (a) await serveur("/arreter", a.toJSON()); localStorage.removeItem(ACTIF); dessinerNotifs(); }
      else { if (a) await serveur("/essai", a.toJSON()); else await abonner(); dessinerNotifs("Essai envoyé."); }
    }
  } catch (x) { console.warn(x); dessinerNotifs("Ça n'a pas marché. Vérifie ta connexion et réessaie."); }
});
function preparerNotifs() {
  dessinerNotifs();
  if (localStorage.getItem(ACTIF) && window.Notification?.permission === "granted") abonner().catch(x => console.warn(x));   // le téléphone change parfois d'adresse d'envoi
}

async function tour() { if (document.hidden || !cle) return; if (Date.now() - dernier > 110000) await relire(); await direct(); }

addEventListener("DOMContentLoaded", async () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../sw.js").catch(() => {});
  const gardee = localStorage.getItem(CLE);
  if (!gardee) return demanderCode();
  cle = octets(gardee); await relire(); direct(); if (cle) preparerNotifs();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) tour(); });
setInterval(tour, 60000);
})();
