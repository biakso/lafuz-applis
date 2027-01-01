// Fiche d'un match, ouverte en touchant un prono : comparaison des équipes, joueurs, derniers matchs, classement.
// Même fichier pour LAFUZ NHL et LAFUZ FTB, PC et téléphone. Original : .lafuz-tel\source\fiche.js (construire.py le copie partout).
"use strict";
(() => {
const ESPN = "https://site.api.espn.com/apis/", WEB = "https://site.web.api.espn.com/apis/", COEUR = "https://sports.core.api.espn.com/v2/", LIIGA = "https://liiga.fi/api/v2/";
const memoire = new Map();
function lire(url) {   // gardé 5 minutes
  const m = memoire.get(url);
  if (m && Date.now() - m.quand < 300000) return m.promesse;
  const promesse = fetch(url, { signal: AbortSignal.timeout(20000) }).then(r => { if (!r.ok) throw new Error(r.status + " " + url); return r.json(); });
  memoire.set(url, { quand: Date.now(), promesse }); promesse.catch(() => memoire.delete(url));
  return promesse;
}
const sinon = (promesse, defaut) => promesse.catch(e => { console.warn(e); return defaut; });   // une partie manquante ne bloque pas le reste
const uni = t => t.normalize("NFD").replace(/[^A-Za-z ]/g, "").toLowerCase().trim();
const rang = n => n === 1 ? "1er" : n + "e";
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const jourCourt = d => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const logo = t => (t?.logos || []).find(l => l.rel?.includes("dark") && !l.rel.includes("scoreboard"))?.href || t?.logos?.[0]?.href || t?.logo || "";
const SIGLES = { LA: "LAK", NJ: "NJD", SJ: "SJS", TB: "TBL", UTAH: "UTA" }, sigle = a => SIGLES[a] || a;
const stats = l => Object.fromEntries((l || []).map(x => [x.name, x.value]));

// --- Lecture, ramenée à une même forme pour les trois championnats ---
const derniersEspn = (s, id) => ((s.lastFiveGames || []).find(x => x.team.id === id)?.events || []).map(e => {
  const chez = e.homeTeamId === id, a = +e.homeTeamScore, b = +e.awayTeamScore;
  return { r: { W: "V", L: "D" }[e.gameResult] || "N", pour: chez ? a : b, contre: chez ? b : a, adv: e.opponent?.displayName || "", abr: e.opponent?.abbreviation, chez, quand: e.gameDate };
}).sort((a, b) => a.quand < b.quand ? 1 : -1);
const faceEspn = (s, nom) => (s.seasonseries || []).flatMap(x => x.events).filter((e, i, l) => e.statusType?.completed && l.findIndex(f => f.id === e.id) === i).map(e => {
  const c = k => e.competitors.find(x => x.homeAway === k);
  return { quand: e.date, dom: nom(c("home").team), ext: nom(c("away").team), sd: c("home").score, se: c("away").score };
}).sort((a, b) => a.quand < b.quand ? 1 : -1).slice(0, 3);

async function foot(p) {
  const S = ESPN + "site/v2/sports/soccer/" + p.ligue, [s, cl] = await Promise.all([lire(`${S}/summary?event=${p.match}`), sinon(lire(`${ESPN}v2/sports/soccer/${p.ligue}/standings`), null)]);
  const cotes = s.header.competitions[0].competitors, ids = ["home", "away"].map(k => cotes.find(c => c.homeAway === k).team);
  const groupes = (cl?.children || []).map(g => g.standings.entries), groupe = groupes.find(g => g.some(e => e.team.id === ids[0].id)) || [];
  const table = groupe.map(e => { const v = stats(e.stats); return { id: e.team.id, nom: e.team.displayName, rang: v.rank, j: v.gamesPlayed, pts: v.points, v: v.wins, n: v.ties, d: v.losses, bp: v.pointsFor, bc: v.pointsAgainst }; }).sort((a, b) => a.rang - b.rang);
  const equipes = await Promise.all(ids.map(async (t, i) => {
    const r = await sinon(lire(`${S}/teams/${t.id}/roster`), { athletes: [] });
    const joueurs = r.athletes.map(a => { const v = stats((a.statistics?.splits?.categories || []).flatMap(c => c.stats)); return { nom: a.displayName, b: v.totalGoals || 0, a: v.goalAssists || 0, j: v.appearances || 0 }; });
    return { nom: [p.dom, p.ext][i], logo: logo(t), chez: !i, ...table.find(x => x.id === t.id), id: t.id, nom: [p.dom, p.ext][i], derniers: derniersEspn(s, t.id), joueurs, absents: [] };
  }));
  return { sport: "foot", max: 3, seuils: [.12, .28], equipes, table, face: faceEspn(s, t => t.displayName), nul: true };
}

async function joueurNhl(s, equipes) {
  const n = uni(s.nom), court = t => { const m = t.split(" "); return m[0][0] + " " + m.slice(1).join(" "); };
  const tous = equipes.flatMap(e => e.effectif.map(a => ({ ...a, equipe: e.nom }))), a = tous.find(x => uni(x.nom) === n) || tous.find(x => court(uni(x.nom)) === court(n));
  if (!a) return null;
  const g = await lire(`${WEB}common/v3/sports/hockey/nhl/athletes/${a.id}/gamelog`), i = k => g.names.indexOf(k);
  const vus = new Set(), matchs = (g.seasonTypes || []).filter(t => /regular/i.test(t.displayName)).flatMap(t => t.categories).filter(c => c.type === "event").flatMap(c => c.events)
    .filter(e => !vus.has(e.eventId) && vus.add(e.eventId)).map(e => ({ b: +e.stats[i("goals")] || 0, a: +e.stats[i("assists")] || 0, quand: g.events[e.eventId]?.gameDate || "", adv: g.events[e.eventId]?.opponent })).sort((x, y) => x.quand < y.quand ? 1 : -1);
  return { nom: s.nom, type: s.type, equipe: a.equipe, matchs };
}
async function nhl(p, s) {
  const m = matchs.get(s.match), S = ESPN + "site/v2/sports/hockey/nhl";
  if (!m) throw new Error("match inconnu");
  const [jour, cl] = await Promise.all([lire(`${S}/scoreboard?dates=${p.jour.replaceAll("-", "")}`), sinon(lire(ESPN + "v2/sports/hockey/nhl/standings"), null)]);
  const ev = jour.events.find(e => { const c = e.competitions[0].competitors; return c.some(x => x.homeAway === "home" && sigle(x.team.abbreviation) === m.dom) && c.some(x => x.homeAway === "away" && sigle(x.team.abbreviation) === m.ext); });
  if (!ev) throw new Error("match introuvable");
  const f = await lire(`${S}/summary?event=${ev.id}`), cotes = f.header.competitions[0].competitors, saison = f.header.season.year, nom = t => EQUIPES[sigle(t.abbreviation)] || t.displayName;
  const table = (cl?.children || []).flatMap(c => c.standings.entries).map(e => { const v = stats(e.stats); return { id: e.team.id, nom: nom(e.team), j: v.gamesPlayed, pts: v.points, v: v.wins, d: v.losses, p: v.otLosses, bp: v.pointsFor, bc: v.pointsAgainst }; })
    .sort((a, b) => b.pts - a.pts || a.j - b.j || b.v - a.v).map((x, i) => ({ ...x, rang: i + 1 }));
  const equipes = await Promise.all(["away", "home"].map(async k => {
    const t = cotes.find(c => c.homeAway === k).team, [r, l] = await Promise.all([sinon(lire(`${S}/teams/${t.id}/roster`), { athletes: [] }), sinon(lire(`${COEUR}sports/hockey/leagues/nhl/seasons/${saison}/types/2/teams/${t.id}/leaders`), { categories: [] })]);
    const effectif = r.athletes.flatMap(g => g.items).map(a => ({ id: a.id, nom: a.displayName })), par = {};
    for (const [cat, champ] of [["goals", "b"], ["assists", "a"]]) for (const x of l.categories.find(c => c.name === cat)?.leaders || []) { const id = x.athlete.$ref.match(/athletes\/(\d+)/)[1]; (par[id] ??= { b: 0, a: 0 })[champ] = x.value; }
    const absents = ((f.injuries || []).find(x => x.team.id === t.id)?.injuries || []).filter(x => x.athlete).map(x => x.athlete.displayName + (/day/i.test(x.status) ? " (incertain)" : ""));
    return { nom: nom(t), logo: logo(t), chez: k === "home", ...table.find(x => x.id === t.id), id: t.id, effectif, joueurs: effectif.filter(a => par[a.id]).map(a => ({ nom: a.nom, ...par[a.id] })), absents,
      derniers: derniersEspn(f, t.id).map(d => ({ ...d, adv: EQUIPES[sigle(d.abr)] || d.adv })) };
  }));
  const vedettes = (await Promise.all([s, s.alternative].filter(x => x?.joueur_id).map(x => sinon(joueurNhl(x, equipes), null)))).filter(Boolean);
  return { sport: "nhl", max: 2, seuils: [.07, .16], equipes, table, face: faceEspn(f, nom), vedettes };
}

async function liiga(p) {
  const saison = +p.jour.slice(0, 4) + (+p.jour.slice(5, 7) >= 7 ? 1 : 0);
  const [prog, cl, js] = await Promise.all([lire(`${LIIGA}schedule?tournament=runkosarja&week=1&season=${saison}`), sinon(lire(`${LIIGA}standings/?season=${saison}&tournament=runkosarja`), { season: [] }),
    sinon(lire(`${LIIGA}players/stats/summed/${saison}/${saison}/runkosarja/false?team=&dataType=basicStats&splitTeams=true`), [])]);
  const g = prog.find(x => x.id === p.match); if (!g) throw new Error("match introuvable");
  const table = cl.season.map(e => ({ id: e.teamId, nom: e.teamName, logo: e.teamLogos?.darkBg, rang: e.ranking, j: e.games, pts: e.points, v: e.wins + e.overtimeWins, d: e.losses, p: e.overtimeLosses, bp: e.goals, bc: e.goalsAgainst })).sort((a, b) => a.rang - b.rang);
  const finis = prog.filter(x => x.ended).sort((a, b) => a.start < b.start ? 1 : -1);
  const equipes = [[g.homeTeamId, g.homeTeamName], [g.awayTeamId, g.awayTeamName]].map(([id, nom], i) => ({ nom, chez: !i, ...table.find(x => x.id === id), id, absents: [],
    derniers: finis.filter(x => x.homeTeamId === id || x.awayTeamId === id).slice(0, 5).map(x => { const chez = x.homeTeamId === id, pour = chez ? x.homeTeamGoals : x.awayTeamGoals, contre = chez ? x.awayTeamGoals : x.homeTeamGoals; return { r: pour > contre ? "V" : "D", pour, contre, adv: chez ? x.awayTeamName : x.homeTeamName, chez, quand: x.start }; }),
    joueurs: js.filter(x => x.teamId === parseInt(id) && !x.goalkeeper).map(x => ({ nom: x.firstName + " " + x.lastName, b: x.goals, a: x.assists })) }));
  const face = finis.filter(x => [x.homeTeamId, x.awayTeamId].every(t => equipes.some(e => e.id === t))).slice(0, 3).map(x => ({ quand: x.start, dom: x.homeTeamName, ext: x.awayTeamName, sd: x.homeTeamGoals, se: x.awayTeamGoals }));
  return { sport: "liiga", max: 3, seuils: [.07, .16], equipes, table, face };
}

// --- Affichage ---
function resume(f) {
  const [a, b] = f.equipes, points = e => e.pts / (e.j * f.max), l = [];
  if (a.j >= 5 && b.j >= 5) {
    const e = points(a) - points(b), [fort, faible] = e >= 0 ? [a, b] : [b, a], x = Math.abs(e), places = `${rang(fort.rang)} contre ${rang(faible.rang)}`;
    l.push(x < f.seuils[0] ? `<b>Les deux équipes sont proches.</b> ${h(a.nom)} est ${rang(a.rang)}, ${h(b.nom)} ${rang(b.rang)}.` : `<b>${h(fort.nom)} est ${x < f.seuils[1] ? "un peu" : "nettement"} plus fort cette saison</b>, ${places}.`);
  } else if (a.j !== undefined) l.push("La saison commence à peine, le classement ne dit pas encore grand-chose.");
  return l;
}
function resumeButs(f) {
  const d = f.equipes.flatMap(e => e.derniers), n = d.filter(x => x.pour + x.contre < 3).length;
  return d.length ? `Sur ${d.length === 10 ? "leurs 5 derniers matchs chacun" : pluriel(d.length, "match") + " récents"}, <b>${n} sur ${d.length}</b> ont fini avec moins de 2,5 buts.` : "";
}
const parMatch = (n, e) => nombre(n / e.j, 1);
function comparer(f) {
  const [a, b] = f.equipes; if (!a.j || !b.j) return "";
  const l = [["Classement", rang(a.rang), rang(b.rang), b.rang - a.rang], ["Points", a.pts, b.pts, 0], ["Matchs joués", a.j, b.j, 0], ["Victoires", a.v, b.v, a.v / a.j - b.v / b.j],
    f.nul ? ["Nuls", a.n, b.n, 0] : ["Défaites en prolongation", a.p, b.p, 0], ["Défaites", a.d, b.d, b.d / b.j - a.d / a.j],
    ["Buts marqués par match", parMatch(a.bp, a), parMatch(b.bp, b), a.bp / a.j - b.bp / b.j], ["Buts encaissés par match", parMatch(a.bc, a), parMatch(b.bc, b), b.bc / b.j - a.bc / a.j]];
  return `<section><h3>Cette saison</h3><table class="duel"><thead><tr><th scope="col">${h(a.nom)}</th><td></td><th scope="col">${h(b.nom)}</th></tr></thead><tbody>${l.map(([n, x, y, s]) => `<tr><td${s > 1e-9 ? ' class="mieux"' : ""}>${x}</td><th scope="row">${n}</th><td${s < -1e-9 ? ' class="mieux"' : ""}>${y}</td></tr>`).join("")}</tbody></table></section>`;
}
const deux = (f, titre, corps, note = "") => `<section><h3>${titre}</h3>${note ? `<p class="note">${note}</p>` : ""}<div class="cote">${f.equipes.map(e => `<div><h4>${h(e.nom)}</h4>${corps(e)}</div>`).join("")}</div></section>`;
const NOM_R = { V: "Victoire", N: "Nul", D: "Défaite" };
const derniers = e => e.derniers.length ? `<ul>${e.derniers.map(d => `<li><span class="rond r${d.r}" title="${NOM_R[d.r]}" aria-label="${NOM_R[d.r]}">${d.r}</span><span><b>${d.pour}-${d.contre}</b> ${d.chez ? "contre" : "chez"} ${h(d.adv)}</span></li>`).join("")}</ul>` : "<p>Pas de match récent.</p>";
function buteurs(e) {
  const l = [...e.joueurs].sort((x, y) => y.b - x.b || y.a - x.a).filter(x => x.b + x.a).slice(0, 3);
  return (l.length ? `<ul>${l.map(x => `<li><span>${h(x.nom)}<small>${pluriel(x.b, "but")}, ${pluriel(x.a, "passe")}</small></span></li>`).join("")}</ul>` : "<p>Pas de chiffres.</p>");
}
function vedette(v) {
  const reussi = m => v.type === "but" ? m.b > 0 : m.b + m.a >= (v.type === "2points" ? 2 : 1), quoi = { but: "A marqué", point: "A fait au moins 1 point", "2points": "A fait au moins 2 points" }[v.type], t = v.matchs, n = t.filter(reussi).length, r = t.slice(0, 5);
  if (!t.length) return "";
  return `<section class="vedette"><h3>${h(v.nom)}</h3><p>${quoi} dans <b>${n} matchs sur ${t.length}</b> cette saison, et dans <b>${r.filter(reussi).length} de ses ${r.length} derniers</b>.</p>
    <p class="note">${pluriel(t.reduce((s, m) => s + m.b, 0), "but")} et ${pluriel(t.reduce((s, m) => s + m.a, 0), "passe")} au total.</p>
    <ul>${r.map(m => `<li><span class="rond ${reussi(m) ? "rV" : "rD"}" aria-label="${reussi(m) ? "Réussi" : "Raté"}">${reussi(m) ? "✓" : "✕"}</span><span><b>${m.b + m.a ? [m.b && pluriel(m.b, "but"), m.a && pluriel(m.a, "passe")].filter(Boolean).join(", ") : "rien"}</b> contre ${h(EQUIPES[sigle(m.adv?.abbreviation)] || m.adv?.displayName || "?")}, ${jourCourt(m.quand)}</span></li>`).join("")}</ul></section>`;
}
function classement(f) {
  if (!f.table.length) return "";
  return `<section><details><summary><h3>Classement complet</h3><span aria-hidden="true">›</span></summary><table class="table"><thead><tr><th>#</th><th>Équipe</th><th>J</th><th>Diff.</th><th>Pts</th></tr></thead><tbody>${f.table.map(x => { const d = x.bp - x.bc; return `<tr${f.equipes.some(e => e.id === x.id) ? ' class="ici"' : ""}><td>${x.rang}</td><td>${h(x.nom)}</td><td>${x.j}</td><td>${d > 0 ? "+" + d : d < 0 ? "−" + -d : 0}</td><td>${x.pts}</td></tr>`; }).join("")}</tbody></table></details></section>`;
}
function corps(f, p) {
  const phrases = resume(f); if (p.type === "buts") phrases.push(resumeButs(f));
  return `${phrases.filter(Boolean).length ? `<div class="bref">${phrases.filter(Boolean).map(x => `<p>${x}</p>`).join("")}</div>` : ""}${(f.vedettes || []).map(vedette).join("")}${comparer(f)}
    ${deux(f, "Derniers matchs", derniers, "Du plus récent au plus ancien" + (f.sport === "foot" ? ", toutes compétitions." : "."))}
    ${f.equipes.some(e => e.joueurs.length) ? deux(f, "Meilleurs buteurs", buteurs) : ""}
    ${f.equipes.some(e => e.absents.length) ? deux(f, "Blessés", e => e.absents.length ? `<p>${h(e.absents.join(", "))}</p>` : "<p>Personne de signalé.</p>") : ""}
    ${f.face.length ? `<section><h3>Quand ils se sont joués</h3><ul>${f.face.map(x => `<li><span>${h(x.dom)} <b>${x.sd} – ${x.se}</b> ${h(x.ext)}<small>${new Date(x.quand).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })}</small></span></li>`).join("")}</ul></section>` : ""}
    ${classement(f)}<p class="note fin">Chiffres d'aujourd'hui. Source : ${f.sport === "liiga" ? "Liiga" : "ESPN"}.</p>`;
}

const style = document.createElement("style");
style.textContent = `
.ligne:has(.voir) { position: relative; } .ligne:has(.voir:hover) { background: var(--creux); }
.voir { border: 0; background: none; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.voir::after { content: ""; position: absolute; inset: 0; } .voir:focus-visible { outline: none; } .voir:focus-visible::after { outline: 2px solid var(--encre); outline-offset: -3px; border-radius: 12px; }
.ligne .invite { color: var(--accent); font-weight: 600; }
html:has(#fiche[open]) { overflow: hidden; }
#fiche { width: min(680px, calc(100% - 32px)); max-width: none; max-height: min(900px, calc(100dvh - 48px)); padding: 0; border: 0; border-radius: 28px; color: var(--encre); background: var(--surface); box-shadow: var(--bord), 0 30px 90px #000a; overflow-y: auto; overscroll-behavior: contain; }
#fiche::backdrop { background: #000a; }
#fiche .haut-fiche { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 12px; padding: 14px 14px 14px 24px; background: var(--surface); border-bottom: 1px solid var(--trait); }
#fiche .haut-fiche div { flex: 1; min-width: 0; } #fiche h2 { font-size: 20px; line-height: 1.25; } #fiche .haut-fiche p { margin: 2px 0 0; color: var(--encre-2); font-size: 14px; }
#fiche .fermer { flex: none; width: 46px; height: 46px; border: 0; border-radius: 50%; background: #ffffff1c; font-size: 20px; cursor: pointer; } #fiche .fermer:hover { background: var(--survol); }
#fiche .contenu { padding: 20px 24px 28px; } #fiche .logos { display: flex; gap: 6px; flex: none; } #fiche .logos img { width: 38px; height: 38px; object-fit: contain; }
#fiche p { margin: 6px 0; } #fiche .bref { padding: 14px 18px; border-radius: 18px; background: var(--bon-fond); font-size: 16px; } #fiche .bref p { margin: 4px 0; }
#fiche section { margin-top: 24px; } #fiche h3 { margin: 0 0 8px; font-size: 17px; } #fiche h4 { margin: 0 0 6px; font-size: 14px; font-weight: 600; color: var(--encre-2); } #fiche .note { color: var(--encre-2); font-size: 14px; } #fiche .fin { margin-top: 24px; }
#fiche table { min-width: 0; table-layout: auto; } #fiche .duel { table-layout: fixed; } #fiche .duel th, #fiche .duel td { text-align: center; padding: 9px 6px; white-space: normal; }
#fiche .duel tbody th { border-top: 1px solid var(--trait); font-size: 14px; font-weight: 400; } #fiche .duel td { font-size: 17px; font-weight: 600; } #fiche .duel thead td { border: 0; } #fiche .duel thead th { color: var(--encre); font-size: 14px; font-weight: 650; } #fiche .duel .mieux { color: var(--bon); }
#fiche .cote { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; } #fiche .cote > div { min-width: 0; }
#fiche ul { list-style: none; margin: 0; padding: 0; } #fiche li { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; overflow-wrap: anywhere; } #fiche li small { display: block; color: var(--encre-2); font-size: 13px; }
#fiche .rond { flex: none; width: 24px; height: 24px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 13px; font-weight: 700; background: #ffffff1c; } #fiche .rV { background: var(--bon-fond); color: var(--bon); } #fiche .rD { background: var(--mauvais-fond); color: var(--mauvais); }
#fiche details { margin: 0; } #fiche summary { display: flex; justify-content: space-between; align-items: center; min-height: 48px; padding: 0 16px; border-radius: 16px; background: var(--creux); } #fiche summary h3 { margin: 0; } #fiche summary span { font-size: 20px; } #fiche details[open] summary span { transform: rotate(90deg); }
#fiche .table { margin-top: 8px; } #fiche .table th, #fiche .table td { padding: 8px 6px; text-align: right; } #fiche .table th:nth-child(2), #fiche .table td:nth-child(2) { text-align: left; white-space: normal; } #fiche .table th:first-child, #fiche .table td:first-child { text-align: right; width: 34px; font-weight: 400; color: var(--encre-2); padding-right: 10px; } #fiche .table .ici td { background: var(--bon-fond); font-weight: 700; color: var(--encre); }
#fiche .attente { padding: 46px 0; text-align: center; color: var(--encre-2); } #fiche .attente button { margin-top: 12px; min-height: 46px; padding: 0 22px; border: 0; border-radius: 99px; background: var(--deg); color: var(--sur-accent); font-weight: 700; cursor: pointer; }
@media (max-width: 760px) { #fiche { width: 100%; max-height: calc(100dvh - 28px - env(safe-area-inset-top)); margin: auto 0 0; border-radius: 26px 26px 0 0; } #fiche .haut-fiche { padding-left: 18px; } #fiche .contenu { padding: 16px 18px calc(28px + env(safe-area-inset-bottom)); } #fiche .cote { gap: 14px; } #fiche .logos img { width: 32px; height: 32px; } }`;
document.head.append(style);
const boite = document.createElement("dialog");
boite.id = "fiche"; boite.setAttribute("aria-labelledby", "fiche-titre"); document.body.append(boite);
let demande = 0;
async function ouvrir(p, s) {
  const moi = ++demande, tete = s && s.type !== "liiga" ? [s.nom + (s.type === "vainqueur" ? " gagne" : ""), infoMatch(s)] : s ? [`${s.nom} gagne`, infoMatch(s)] : [`${p.dom} – ${p.ext}`, `${h(p.nom)} · ${h(p.championnat)}`];
  boite.innerHTML = `<div class="haut-fiche"><span class="logos"></span><div><h2 id="fiche-titre">${h(tete[0])}</h2><p>${tete[1]}</p></div><button class="fermer" aria-label="Fermer">✕</button></div><div class="contenu" aria-live="polite"><div class="attente">Je cherche les chiffres…</div></div>`;
  if (!boite.open) boite.showModal();
  boite.scrollTop = 0;
  try {
    const f = await (!s ? foot(p) : s.type === "liiga" ? liiga(p) : nhl(p, s));
    if (moi !== demande) return;
    boite.querySelector(".contenu").innerHTML = corps(f, p);
    for (const e of f.equipes) if (e.logo) { const i = new Image(); i.alt = ""; i.onerror = () => i.remove(); i.src = e.logo; boite.querySelector(".logos").append(i); }
  } catch (e) {
    console.warn(e); if (moi !== demande) return;
    boite.querySelector(".contenu").innerHTML = '<div class="attente">Je n\'arrive pas à lire les chiffres de ce match.<br><button>Réessayer</button></div>';
    boite.querySelector(".attente button").onclick = () => ouvrir(p, s);
  }
}
boite.addEventListener("click", e => { if (e.target === boite || e.target.closest(".fermer")) boite.close(); });
boite.addEventListener("close", () => demande++);
document.addEventListener("click", e => {
  const b = e.target.closest("[data-fiche]"); if (!b) return;
  const [, cle, i] = b.dataset.fiche.match(/^(.*)#(\d*)$/), p = pronos().find(x => x.cle === cle);
  if (p) ouvrir(p, i === "" ? null : p.selections[+i]);
});
})();
