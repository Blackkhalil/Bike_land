// La location libre en ligne (demande de l'exploitant du 29 novembre 2026) :
// son interrupteur, et le matin du week-end, ouvert dès 7 h tant qu'aucune
// sortie en groupe n'est réservée. En mode démonstration : aucune base réelle,
// aucun paiement réel, aucun email réel.
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

for (const nom of ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "ADMIN_PASSWORD", "REVALIDATION_SECRET", "SASPAY_API_KEY", "RESEND_API_KEY"]) {
  delete process.env[nom];
}
process.env.BIKELAND_ROLE = "admin";
const projet = fileURLToPath(new URL("../../", import.meta.url));
const charger = (f: string) => import(pathToFileURL(join(projet, f)).href);
const { POST: reserver } = await charger("src/app/api/reservations/route.ts");
const { POST: heures } = await charger("src/app/api/disponibilite/heures/route.ts");
const { POST: ouvrirOuFermer } = await charger("src/app/api/admin/ouverture/route.ts");
const { POST: comptoir } = await charger("src/app/api/admin/especes/route.ts");
const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");
const { CODE_LOCATION_LIBRE, MESSAGE_LOCATION_LIBRE_FERMEE } = await charger("src/data/offres.ts");
const { resumeEvenement } = await charger("src/lib/journal.ts");

let echecs = 0;
const normaliser = (v: unknown) => JSON.stringify(v)?.replace(/[  ]/g, " ");
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = normaliser(obtenu) === normaliser(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${normaliser(obtenu)} au lieu de ${normaliser(attendu)}`}`);
};
const appeler = async (route: (r: Request) => Promise<Response>, url: string, corps: unknown, ip = "203.0.113.120") => {
  const reponse = await route(
    new Request(`http://localhost${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(corps),
    }),
  );
  return { statut: reponse.status, donnees: await reponse.json() };
};
const jourSemaine = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const prochain = (depuis: string, jour: number) => {
  let date = depuis;
  while (jourSemaine(date) !== jour) date = ajouterJours(date, 1);
  return date;
};

// Des jours lointains, que l'historique de démonstration (deux mois devant au
// plus) ne touche pas : un samedi par scénario.
const S1 = prochain(ajouterJours(aujourdhui(), 400), 6);
const D1 = ajouterJours(S1, 1);
const S2 = ajouterJours(S1, 7);
const S3 = ajouterJours(S1, 14);
const S4 = ajouterJours(S1, 21);
const MARDI = prochain(ajouterJours(aujourdhui(), 400), 2);

let numero = 0;
const location = (date: string, heureDebut: number, dureeHeures: number, gamme = "CLASSIQUE") => {
  numero += 1;
  return {
    gamme,
    offre: "location-libre",
    nombrePersonnes: 1,
    dureeHeures,
    dateDebut: date,
    dateFin: date,
    heureDebut,
    options: [],
    client: { prenom: "Awa", nom: `Libre ${numero}`, email: `libre.${numero}@example.com`, telephone: `+229 01 97 10 ${String(numero).padStart(2, "0")} 01` },
    moyenPaiement: "MTN_MONEY",
    cgvAcceptees: true,
  };
};
const reserverLocation = (date: string, heureDebut: number, dureeHeures: number) =>
  appeler(reserver, "/api/reservations", location(date, heureDebut, dureeHeures), `203.0.113.${130 + (numero % 100)}`);
const heuresDu = async (date: string) => (await appeler(heures, "/api/disponibilite/heures", { date })).donnees;

// Une sortie en groupe, écrite comme le ferait la vente en ligne : en attente
// de paiement depuis un instant, elle compte déjà.
const sortie = (offre: string, date: string, debutMinute: number, finMinute: number, velos: number | Record<string, number>) => {
  numero += 1;
  const personnes = typeof velos === "number" ? velos : Object.values(velos).reduce((t, n) => t + n, 0);
  return depot.creerReservationGroupe({
    offre,
    date,
    debutMinute,
    finMinute,
    velos,
    nombrePersonnes: personnes,
    totalXof: 31250,
    details: { totalXof: 31250 },
    client: { prenom: "Koffi", nom: `Groupe ${numero}`, email: `groupe.libre.${numero}@example.com`, telephone: "+229 01 97 00 00 02" },
    moyenPaiement: "MTN_MONEY",
    cgvAcceptees: true,
  });
};
const etatDemo = () =>
  (globalThis as Record<symbol, { reservations: { reference: string; creeLe: string }[] } | undefined>)[
    Symbol.for("bikeland.demo.etat")
  ]!;

console.log("\n— Un samedi sans sortie réservée");
let jour = await heuresDu(S1);
verifier("ouverte en ligne", jour.ouverte, true);
verifier("premier départ à 7 h", jour.premierDepart, 7);
verifier("1 h : 7 h et 8 h proposés", [jour.parDuree["1"].includes(7), jour.parDuree["1"].includes(8)], [true, true]);
verifier("2 h : de 7 h à 20 h", jour.parDuree["2"], [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
let r = await reserverLocation(S1, 7, 1);
verifier("réserver à 7 h : 201, confirmée en démonstration", [r.statut, r.donnees.confirmee], [201, true]);
r = await reserverLocation(S1, 8, 2);
verifier("réserver à 8 h : 201", r.statut, 201);

console.log("\n— Le même samedi, un road trip en groupe réservé de 8 h à 12 h");
const groupe = await sortie("road-trip-groupe", S1, 480, 720, 3);
verifier("le road trip en groupe attend son paiement", groupe.reservation.statut, "EN_ATTENTE_PAIEMENT");
verifier("le serveur le voit parmi les sorties du jour", await depot.sortiesDuJour(S1), [{ offre: "road-trip-groupe", debutMinute: 480, finMinute: 720 }]);
jour = await heuresDu(S1);
verifier("les heures prises sont dites : 8 h - 12 h", jour.sorties, [{ debutMinute: 480, finMinute: 720 }]);
verifier("1 h : 7 h, puis 12 h", jour.parDuree["1"].slice(0, 2), [7, 12]);
verifier("2 h : plus de 7 h, 12 h d'abord", jour.parDuree["2"][0], 12);
r = await reserverLocation(S1, 7, 1);
verifier("7 h pour 1 h : 201", r.statut, 201);
r = await reserverLocation(S1, 7, 2);
verifier("7 h pour 2 h : refusée, 409 COMPLET", [r.statut, r.donnees.code], [409, "COMPLET"]);
verifier(
  "…le message dit les heures de la sortie",
  r.donnees.erreur,
  "Ce jour-là, de 8 h à 12 h, nos vélos partent en sortie avec un groupe : la location libre ne peut pas empiéter sur ces heures. Choisissez un départ avant ou après.",
);
r = await reserverLocation(S1, 8, 1);
verifier("8 h : refusée", [r.statut, r.donnees.code], [409, "COMPLET"]);
r = await reserverLocation(S1, 11, 1);
verifier("11 h : refusée", r.statut, 409);
r = await reserverLocation(S1, 12, 1);
verifier("12 h : 201", r.statut, 201);
// La transaction qui écrit relit les sorties : une page qui aurait échappé au
// contrôle de la route ne passe pas pour autant.
const ecriture = await depot
  .creerReservation({ ...location(S1, 9, 1, "PREMIUM"), moyenPaiement: "MTN_MONEY" })
  .then(() => "écrite", (e: Error) => e.name);
verifier("écriture directe à 9 h : HoraireIndisponibleError, rien d'écrit", ecriture, "HoraireIndisponibleError");
const auComptoir = await depot
  .creerReservation({ ...location(S1, 9, 1, "PREMIUM"), moyenPaiement: "ESPECES", encaissement: { par: "Koffi" } })
  .then((resultat: { reservation: { statut: string } }) => resultat.reservation.statut, (e: Error) => e.name);
verifier("au comptoir, 9 h ce samedi : vendue quand même", auComptoir, "CONFIRMEE");

console.log("\n— Le dimanche, Gbashi Bike groupe réservé de 7 h à 11 h");
await sortie("gbashi-groupe", D1, 420, 660, { CLASSIQUE: 2, PREMIUM: 1 });
jour = await heuresDu(D1);
verifier("7 h n'est plus proposé", jour.parDuree["1"].includes(7), false);
verifier("11 h l'est", jour.parDuree["1"][0], 11);
r = await reserverLocation(D1, 7, 1);
verifier("7 h : refusée", [r.statut, r.donnees.code], [409, "COMPLET"]);

console.log("\n— Un mardi");
jour = await heuresDu(MARDI);
verifier("premier départ à 8 h", [jour.premierDepart, jour.parDuree["1"][0]], [8, 8]);
r = await reserverLocation(MARDI, 7, 1);
verifier("7 h : refusée, 422, hors des heures du jour", [r.statut, Boolean(r.donnees.champs?.heureDebut)], [422, true]);
verifier(
  "…le message dit les heures",
  r.donnees.erreur,
  "Cette heure de départ n'est pas proposée : ce jour-là, départs de 8 h à 20 h, vélo rendu à 22 h au plus tard. Aucun montant n'a été prélevé.",
);
r = await reserverLocation(MARDI, 8, 1);
verifier("8 h : 201", r.statut, 201);

console.log("\n— Une sortie annulée ou expirée ne bloque rien");
const annulee = await sortie("road-trip-groupe", S2, 480, 720, 3);
await depot.annulerReservation(annulee.reservation.reference);
verifier("annulée : 8 h proposé", (await heuresDu(S2)).parDuree["1"].includes(8), true);
r = await reserverLocation(S2, 8, 1);
verifier("annulée : 8 h réservé, 201", r.statut, 201);
const enAttente = await sortie("road-trip-groupe", S3, 480, 720, 3);
verifier("en attente depuis un instant : 8 h bloqué", (await heuresDu(S3)).parDuree["1"].includes(8), false);
const ligne = etatDemo().reservations.find((x) => x.reference === enAttente.reservation.reference);
if (ligne) ligne.creeLe = new Date(Date.now() - 31 * 60_000).toISOString();
verifier("jamais payée depuis 31 minutes : 8 h de nouveau proposé", (await heuresDu(S3)).parDuree["1"].includes(8), true);
r = await reserverLocation(S3, 8, 1);
verifier("expirée : 8 h réservé, 201", r.statut, 201);

console.log("\n— L'interrupteur « Location libre en ligne »");
let reglage = await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: false, prenom: "Koffi" });
verifier("fermée depuis le tableau de bord : 200", reglage.statut, 200);
const ligneJournal = (await depot.listerJournal({ type: "interrupteur-location-libre" }))[0];
verifier("écrit au journal, signé", [ligneJournal?.details.actif, ligneJournal?.auteur], [false, "admin (Koffi)"]);
verifier(
  "en clair",
  resumeEvenement(ligneJournal).titre,
  "Location libre en ligne fermée : le site ne la propose plus",
);
r = await reserverLocation(S4, 10, 1);
verifier("le site refuse : 403 FERME", [r.statut, r.donnees.code], [403, "FERME"]);
verifier("…avec le message, et rien n'est prélevé", r.donnees.erreur, `${MESSAGE_LOCATION_LIBRE_FERMEE} Aucun montant n'a été prélevé.`);
jour = await heuresDu(S4);
verifier("aucune heure proposée", [jour.ouverte, jour.parDuree["1"]], [false, []]);
// Le comptoir vend toujours : un mardi proche (la vente au comptoir se prend
// à 60 jours au plus), un vélo libre de 14 h à 16 h.
const mardiProche = prochain(ajouterJours(aujourdhui(), 1), 2);
const libres = (await depot.velosLibres(mardiProche, 14, 16)) as { id: string }[];
const venteDeBase = { veloId: libres[0].id, offre: "location-libre", dureeHeures: 2, date: mardiProche, heureDebut: 14, codeParrainage: "" };
const devis = await appeler(comptoir, "/api/admin/especes", { action: "devis", ...venteDeBase });
verifier("comptoir, devis : 200", devis.statut, 200);
const vente = await appeler(comptoir, "/api/admin/especes", {
  ...venteDeBase,
  client: { prenom: "Awa", nom: "Comptoir", email: "awa.comptoir@example.com", telephone: "" },
  encaissePar: "Koffi",
  montantAttenduXof: devis.donnees.totalXof,
  cleVente: "cle-location-libre-fermee-1",
  cgvAcceptees: true,
});
verifier("comptoir, location libre fermée en ligne : vendue, 201", vente.statut, 201);
verifier("…confirmée", (await depot.trouverReservationParReference(vente.donnees.reference))?.statut, "CONFIRMEE");
reglage = await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: true });
verifier("rouverte : 200", reglage.statut, 200);
verifier("rouverte : au journal, signée « admin »", (await depot.listerJournal({ type: "interrupteur-location-libre" }))[0]?.auteur, "admin");
r = await reserverLocation(S4, 10, 1);
verifier("rouverte : le site la reprend, 201", r.statut, 201);

console.log("\n— Réglages des produits : le bloc « Location libre »");
const { POST: regler } = await charger("src/app/api/admin/reglages/route.ts");
const { REGLAGES_LOCATION_LIBRE_PAR_DEFAUT: DEFAUT } = await charger("src/data/reglages.ts");
const { calculerDevis } = await charger("src/lib/tarification.ts");
const { lireReglages } = await charger("src/lib/reglages.ts");
verifier("valeurs de départ : 8 h, 7 h le week-end, 20 h, 22 h, 5 000 F", [DEFAUT.premierDepartSemaine, DEFAUT.premierDepartWeekend, DEFAUT.dernierDepart, DEFAUT.retourAuPlusTard, DEFAUT.cautionXof], [8, 7, 20, 22, 5000]);
let reponse = await appeler(regler, "/api/admin/reglages", { produit: "locationLibre", reglages: { ...DEFAUT, dernierDepart: 23 } });
verifier("ordre refusé (dernier départ après le retour) : 422, le champ le dit", [reponse.statut, Boolean(reponse.donnees.champs?.retourAuPlusTard)], [422, true]);
const grille = { ...DEFAUT.grille, PREMIUM: [{ heures: 1, prixXof: 2000 }, { heures: 2, prixXof: 3500 }] };
reponse = await appeler(regler, "/api/admin/reglages", {
  produit: "locationLibre",
  reglages: { ...DEFAUT, premierDepartWeekend: 6, cautionXof: 4000, grille },
  prenom: "Koffi",
});
verifier("enregistré : 200", reponse.statut, 200);
const relus = (await lireReglages()).locationLibre;
verifier("relus : 6 h le week-end, caution 4 000 F, Premium sans 3 h ni 4 h", [relus.premierDepartWeekend, relus.cautionXof, relus.grille.PREMIUM.length], [6, 4000, 2]);
verifier(
  "au journal, ce qui a changé : 6 lignes, signées",
  [((await depot.listerJournal({ type: "reglages-location-libre" }))[0]?.details.changements as string[]).length, (await depot.listerJournal({ type: "reglages-location-libre" }))[0]?.auteur],
  [6, "admin (Koffi)"],
);
jour = await heuresDu(S4);
verifier("le samedi, dès 6 h", jour.premierDepart, 6);
const devisEnLigne = calculerDevis({ offre: "location-libre", gamme: "PREMIUM", dureeHeures: 1 }, await lireReglages());
const devisComptoir = calculerDevis({ offre: "location-libre", gamme: "PREMIUM", dureeHeures: 1, especes: true }, await lireReglages());
verifier("le prix réglé en ligne, 125 F de moins au comptoir, la caution réglée", [devisEnLigne.totalXof, devisComptoir.totalXof, devisEnLigne.cautionXof], [2000, 1875, 4000]);
const premium3h = await appeler(reserver, "/api/reservations", { ...location(S4, 14, 3, "PREMIUM") });
verifier("Premium 3 h, plus proposé : 422 sur la durée", [premium3h.statut, Boolean(premium3h.donnees.champs?.dureeHeures)], [422, true]);
const premium1h = await appeler(reserver, "/api/reservations", { ...location(S4, 14, 1, "PREMIUM") });
const enregistreePremium = await depot.trouverReservationParReference(premium1h.donnees.reference);
verifier("Premium 1 h : 201, au prix réglé, caution réglée", [premium1h.statut, enregistreePremium?.totalXof, enregistreePremium?.cautionXof], [201, 2000, 4000]);
await appeler(regler, "/api/admin/reglages", { produit: "locationLibre", reglages: DEFAUT });
verifier("valeurs de départ remises", (await lireReglages()).locationLibre.premierDepartWeekend, 7);
verifier("la réservation déjà prise garde son prix", (await depot.trouverReservationParReference(premium1h.donnees.reference))?.totalXof, 2000);

console.log(`\n${echecs === 0 ? "Tout est bon." : `${echecs} échec(s).`}`);
process.exit(echecs === 0 ? 0 : 1);
