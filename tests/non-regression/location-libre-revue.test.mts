// La location libre après la revue du 29 novembre 2026 : ce que les trois
// revues (code, abus, navigateur) ont relevé, corrigé et vérifié ici. En mode
// démonstration : aucune base réelle, aucun paiement réel, aucun email réel.
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

for (const nom of ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "ADMIN_PASSWORD", "REVALIDATION_SECRET", "SASPAY_API_KEY", "RESEND_API_KEY"]) {
  delete process.env[nom];
}
process.env.BIKELAND_ROLE = "admin";
const projet = fileURLToPath(new URL("../../", import.meta.url));
const charger = (f: string) => import(pathToFileURL(join(projet, f)).href);
const { POST: regler } = await charger("src/app/api/admin/reglages/route.ts");
const { REGLAGES_LOCATION_LIBRE_PAR_DEFAUT: DEFAUT } = await charger("src/data/reglages.ts");
const { prixEntreeLocation, prixMinimumLocation, GRILLE_HORAIRE } = await charger("src/data/offres.ts");
const { veloALouer } = await charger("src/lib/donnees-structurees.ts");
const { lireReglages } = await charger("src/lib/reglages.ts");

let echecs = 0;
const normaliser = (v: unknown) => JSON.stringify(v)?.replace(/[  ]/g, " ");
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = normaliser(obtenu) === normaliser(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${normaliser(obtenu)} au lieu de ${normaliser(attendu)}`}`);
};
const appeler = async (route: (r: Request) => Promise<Response>, url: string, corps: unknown, ip = "203.0.113.140") => {
  const reponse = await route(
    new Request(`http://localhost${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(corps),
    }),
  );
  return { statut: reponse.status, donnees: await reponse.json() };
};
type Palier = { heures: number; prixXof: number };
const sans = (paliers: Palier[], heures: number) => paliers.filter((palier) => palier.heures !== heures);
const avec = (paliers: Palier[], heures: number, prixXof: number) =>
  paliers.map((palier) => (palier.heures === heures ? { heures, prixXof } : palier));
const reglerLocation = (reglages: unknown) => appeler(regler, "/api/admin/reglages", { produit: "locationLibre", reglages });

console.log("\n— Le prix d'une heure est obligatoire dans chaque gamme");
let reponse = await reglerLocation({ ...DEFAUT, grille: { ...DEFAUT.grille, PRESTIGE: sans(DEFAUT.grille.PRESTIGE, 1) } });
verifier("Prestige sans 1 h : refusé, 422", reponse.statut, 422);
verifier(
  "…la case 1 h du Prestige est signalée, avec la raison",
  reponse.donnees.champs?.["grille.PRESTIGE.1"],
  "Prestige : le prix d'une heure est obligatoire, c'est le prix à l'heure que le site annonce.",
);
verifier("…rien n'est enregistré", (await lireReglages()).locationLibre.grille.PRESTIGE.length, 4);
reponse = await reglerLocation({ ...DEFAUT, grille: { ...DEFAUT.grille, PRESTIGE: sans(DEFAUT.grille.PRESTIGE, 4) } });
verifier("Prestige sans 4 h : accepté, 200", reponse.statut, 200);
await reglerLocation(DEFAUT);

console.log("\n— Une erreur de prix dit sa gamme et sa durée");
// Premium sans 2 h : la case 3 h est la deuxième de la liste envoyée.
reponse = await reglerLocation({ ...DEFAUT, grille: { ...DEFAUT.grille, PREMIUM: avec(sans(DEFAUT.grille.PREMIUM, 2), 3, 150) } });
verifier("Premium 3 h à 150 F : 422", reponse.statut, 422);
verifier(
  "…la case Premium 3 h, pas le rang dans la liste",
  [Object.keys(reponse.donnees.champs ?? {}), reponse.donnees.champs?.["grille.PREMIUM.3"]],
  [["grille.PREMIUM.3"], "Premium, 3 h : 200 F au moins, le Mobile Money n'encaisse pas moins."],
);
reponse = await reglerLocation({ ...DEFAUT, premierDepartWeekend: 7.5 });
verifier("7,5 h le week-end : refusé, heure pleine", reponse.donnees.champs?.premierDepartWeekend, "Heure pleine, par exemple 7, 8 ou 20.");
verifier("…le message général, insécable avant les deux-points", reponse.donnees.erreur, "Certains réglages ne conviennent pas : voyez les champs signalés.");

console.log("\n— Le prix « à l'heure » est toujours celui d'une heure");
const grilleDesordre = { ...GRILLE_HORAIRE, PRESTIGE: [{ heures: 2, prixXof: 4125 }, { heures: 1, prixXof: 2125 }] };
verifier("prix d'entrée : celui d'une heure, pas le premier palier", prixEntreeLocation("PRESTIGE", grilleDesordre), 2125);
verifier("prix minimum : le plus bas des prix d'une heure", prixMinimumLocation(GRILLE_HORAIRE), 1125);
const velo = { nom: "Essai", slug: "essai", gamme: "PRESTIGE", statut: "DISPONIBLE", description: "", accroche: "" };
const sansUneHeure = { ...GRILLE_HORAIRE, PRESTIGE: [{ heures: 2, prixXof: 4125 }] };
verifier(
  "données pour Google : pas d'offre « à l'heure » sans prix d'une heure",
  veloALouer(velo, 1, sansUneHeure).offers.some((offre: { name: string }) => offre.name === "Location à l'heure"),
  false,
);
verifier(
  "…et l'offre à l'heure porte le prix d'une heure quand il existe",
  veloALouer(velo, 1, GRILLE_HORAIRE).offers.find((offre: { name: string }) => offre.name === "Location à l'heure")?.price,
  GRILLE_HORAIRE.PRESTIGE.find((palier: Palier) => palier.heures === 1).prixXof,
);

/* ---------------------------------------- Le calendrier et les dépôts */

const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");
const { HORAIRES_LOCATION_LIBRE_PAR_DEFAUT: HORAIRES } = await charger("src/data/offres.ts");
const { joursDuCalendrier, resteUneHeureLibre } = await charger("src/lib/db/contrat.ts");
const { calendrierDeLaGamme, lireOuverture } = await charger("src/lib/ouverture.ts");
const { confirmerParSasPay } = await charger("src/lib/paiement-confirmation.ts");

const jourSemaine = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const prochain = (depuis: string, jour: number) => {
  let date = depuis;
  while (jourSemaine(date) !== jour) date = ajouterJours(date, 1);
  return date;
};
// Des jours lointains, que l'historique de démonstration ne touche pas.
const LOIN = ajouterJours(aujourdhui(), 420);
const SAMEDI = prochain(LOIN, 6);
const DIMANCHE = ajouterJours(SAMEDI, 1);
const MARDI = ajouterJours(SAMEDI, 3);
const MERCREDI = ajouterJours(SAMEDI, 4);
type Resa = { reference: string; statut: string; totalXof: number; creeLe: string; lignes: { veloId: string }[]; paiements: { referenceFournisseur?: string; estCaution: boolean }[] };
const etatDemo = () =>
  (globalThis as Record<symbol, { reservations: { reference: string; creeLe: string }[] } | undefined>)[Symbol.for("bikeland.demo.etat")]!;
const vieillir = (reference: string, minutes: number) => {
  const ligne = etatDemo().reservations.find((r) => r.reference === reference);
  if (ligne) ligne.creeLe = new Date(Date.now() - minutes * 60_000).toISOString();
};
let numero = 0;
const prestiges = ((await depot.listerVelos()) as { id: string; gamme: string; statut: string }[]).filter(
  (velo) => velo.gamme === "PRESTIGE" && velo.statut !== "MAINTENANCE" && velo.statut !== "RETIRE",
);
// Tous les vélos Prestige, de cette heure à celle-là, réservés en ligne (en
// attente de paiement depuis un instant : ils comptent déjà).
const louerPrestiges = async (date: string, heureDebut: number, dureeHeures: number) => {
  numero += 1;
  return (
    await depot.creerReservation({
      gamme: "PRESTIGE",
      offre: "location-libre",
      nombrePersonnes: prestiges.length,
      dureeHeures,
      dateDebut: date,
      dateFin: date,
      heureDebut,
      options: [],
      client: { prenom: "Awa", nom: `Calendrier ${numero}`, email: `calendrier.${numero}@example.com`, telephone: `+229 01 97 20 ${String(numero).padStart(2, "0")} 01` },
      moyenPaiement: "MTN_MONEY",
      cgvAcceptees: true,
    })
  ).reservation as Resa;
};
// Une sortie en groupe sur trois vélos Classique : elle ne prend aucun Prestige.
const sortieClassique = async (date: string, debutMinute: number, finMinute: number) => {
  numero += 1;
  return (
    await depot.creerReservationGroupe({
      offre: "gbashi-groupe",
      date,
      debutMinute,
      finMinute,
      velos: { CLASSIQUE: 3 },
      nombrePersonnes: 3,
      totalXof: 31250,
      details: { totalXof: 31250 },
      client: { prenom: "Koffi", nom: `Groupe ${numero}`, email: `groupe.revue.${numero}@example.com`, telephone: "+229 01 97 00 00 05" },
      moyenPaiement: "MTN_MONEY",
      cgvAcceptees: true,
    })
  ).reservation as Resa;
};
const calendrierPrestige = async () =>
  calendrierDeLaGamme("PRESTIGE", prestiges, await lireOuverture(), (await lireReglages()).locationLibre) as Promise<{
    pleins: string[];
    entames: string[];
  }>;
const etatDuJour = (calendrier: { pleins: string[]; entames: string[] }, jour: string) =>
  calendrier.pleins.includes(jour) ? "plein" : calendrier.entames.includes(jour) ? "entamé" : "libre";

console.log("\n— Le calendrier d'une gamme compte les heures réglées, pas 8 h - 22 h");
verifier("règle seule : un samedi pris de 8 h à 22 h garde 7 h, il n'est pas barré", joursDuCalendrier([{ debut: SAMEDI, fin: SAMEDI, heureDebut: 8, heureFin: 22 }], [], HORAIRES, 1), { pleins: [], entames: [SAMEDI] });
verifier("règle seule : le mardi, pris de 8 h à 22 h, il l'est", joursDuCalendrier([{ debut: MARDI, fin: MARDI, heureDebut: 8, heureFin: 22 }], [], HORAIRES, 1).pleins, [MARDI]);
verifier(
  "règle seule : une sortie réservée sur les heures libres qui restent le barre aussi",
  joursDuCalendrier([{ debut: SAMEDI, fin: SAMEDI, heureDebut: 12, heureFin: 24 }], [{ date: SAMEDI, offre: "gbashi-groupe", debutMinute: 420, finMinute: 720 }], HORAIRES, 1).pleins,
  [SAMEDI],
);
verifier(
  "règle seule : la plus courte durée de la gamme compte (2 h, une heure libre ne suffit pas)",
  joursDuCalendrier([{ debut: MARDI, fin: MARDI, heureDebut: 9, heureFin: 22 }], [], HORAIRES, 2).pleins,
  [MARDI],
);
for (const [debut, duree] of [[8, 4], [12, 4], [16, 4], [20, 2]]) await louerPrestiges(SAMEDI, debut, duree);
let calendrier = await calendrierPrestige();
verifier("Prestige pris de 8 h à 22 h un samedi : pas barré, partiellement réservé (7 h reste)", etatDuJour(calendrier, SAMEDI), "entamé");
verifier("…et le catalogue filtré ce samedi garde le vélo (dès 7 h)", ((await depot.listerVelos({ dateDebut: SAMEDI, dateFin: SAMEDI })) as { id: string }[]).some((v) => v.id === prestiges[0]?.id), true);
verifier("…la règle du catalogue : 7 h libre le samedi", resteUneHeureLibre([{ debut: SAMEDI, fin: SAMEDI, heureDebut: 8, heureFin: 22 }], SAMEDI, SAMEDI, HORAIRES), true);
await louerPrestiges(SAMEDI, 7, 1);
calendrier = await calendrierPrestige();
verifier("pris aussi de 7 h à 8 h : barré « Journée complète »", etatDuJour(calendrier, SAMEDI), "plein");
for (const [debut, duree] of [[8, 4], [12, 4], [16, 4], [20, 2]]) await louerPrestiges(MARDI, debut, duree);
verifier("un mardi pris de 8 h à 22 h, réglages de départ : barré", etatDuJour(await calendrierPrestige(), MARDI), "plein");
const DEFAUT_LIBRE = (await lireReglages()).locationLibre;
reponse = await reglerLocation({ ...DEFAUT_LIBRE, dernierDepart: 22, retourAuPlusTard: 23 });
verifier("dernier départ réglé à 22 h, retour à 23 h : enregistré", reponse.statut, 200);
verifier("…le même mardi n'est plus barré : 22 h reste", etatDuJour(await calendrierPrestige(), MARDI), "entamé");
reponse = await reglerLocation({ ...DEFAUT_LIBRE, dernierDepart: 18, retourAuPlusTard: 20 });
for (const [debut, duree] of [[8, 4], [12, 4], [16, 4]]) await louerPrestiges(MERCREDI, debut, duree);
verifier("dernier départ 18 h, retour 20 h : un mercredi pris de 8 h à 20 h est barré", etatDuJour(await calendrierPrestige(), MERCREDI), "plein");
await reglerLocation(DEFAUT_LIBRE);
for (const [debut, duree] of [[12, 4], [16, 4], [20, 2]]) await louerPrestiges(DIMANCHE, debut, duree);
verifier("un dimanche, Prestige pris de 12 h à 22 h : partiellement réservé", etatDuJour(await calendrierPrestige(), DIMANCHE), "entamé");
await sortieClassique(DIMANCHE, 420, 720);
verifier("…une sortie en groupe réservée de 7 h à 12 h, en Classique : barré", etatDuJour(await calendrierPrestige(), DIMANCHE), "plein");
verifier("…les sorties datées, lues par le dépôt", ((await depot.sortiesEntre(DIMANCHE, DIMANCHE)) as unknown[]).length, 1);

console.log("\n— Paiement tardif d'une location libre, une sortie réservée entre-temps");
const SAMEDI2 = ajouterJours(SAMEDI, 7);
const SAMEDI3 = ajouterJours(SAMEDI, 14);
const SAMEDI4 = ajouterJours(SAMEDI, 21);
const paiementDe = (resa: Resa, id: string) => ({
  id,
  statut: "SUCCESS",
  montantDemandeXof: resa.totalXof,
  montantDebiteXof: resa.totalXof,
  montantNetXof: resa.totalXof,
  urlCheckout: "",
  reference: resa.reference,
});
const tardive = await louerPrestiges(SAMEDI2, 9, 1);
vieillir(tardive.reference, 31);
await sortieClassique(SAMEDI2, 480, 720);
const issueTardive = await confirmerParSasPay({ reference: tardive.reference, paiement: paiementDe(tardive, "TX-REVUE-TARD-1"), lienSuivi: "http://localhost/suivi" });
const apresTardive = (await depot.trouverReservationParReference(tardive.reference)) as Resa;
verifier(
  "payée 31 minutes après, une sortie réservée depuis sur 8 h - 12 h : à rembourser, rien de confirmé",
  [issueTardive.issue, apresTardive.statut, apresTardive.paiements.find((p) => !p.estCaution)?.referenceFournisseur],
  ["creneau-perdu", "EN_ATTENTE_PAIEMENT", "TX-REVUE-TARD-1"],
);
const tardive2 = await louerPrestiges(SAMEDI3, 9, 1);
vieillir(tardive2.reference, 31);
await sortieClassique(SAMEDI3, 480, 720);
const direct = await depot.confirmerPaiement(tardive2.reference, "TX-REVUE-TARD-2").then(() => "confirmée", (e: Error) => e.name);
verifier("la transaction qui confirme le refuse aussi : ConflitDisponibiliteError", direct, "ConflitDisponibiliteError");
// La location réservée il y a 31 minutes, la sortie il y a 21 : pendant que
// la location attendait encore son paiement.
const avant = await louerPrestiges(SAMEDI4, 9, 1);
const sortiePendantLAttente = await sortieClassique(SAMEDI4, 480, 720);
vieillir(avant.reference, 31);
vieillir(sortiePendantLAttente.reference, 21);
const issueAvant = await confirmerParSasPay({ reference: avant.reference, paiement: paiementDe(avant, "TX-REVUE-TARD-3"), lienSuivi: "http://localhost/suivi" });
verifier("une sortie réservée pendant que la location attendait encore : la location était là avant, confirmée", issueAvant.issue, "confirmee");

console.log("\n— Au comptoir : le retour réglé, et une durée sans prix");
const { POST: comptoir } = await charger("src/app/api/admin/especes/route.ts");
const { calculerModification, venteAModifier } = await charger("src/lib/modification-vente.ts");
const mardiProche = prochain(ajouterJours(aujourdhui(), 3), 2);
const devisComptoir = async (veloId: string, heureDebut: number, dureeHeures: number) =>
  appeler(comptoir, "/api/admin/especes", { action: "devis", veloId, offre: "location-libre", dureeHeures, date: mardiProche, heureDebut, codeParrainage: "" });
const libresLeSoir = (await depot.velosLibres(mardiProche, 21, 23)) as { id: string; gamme: string }[];
const classiqueDuSoir = libresLeSoir.find((velo) => velo.gamme === "CLASSIQUE")!;
reponse = await devisComptoir(classiqueDuSoir.id, 21, 2);
verifier(
  "retour réglé à 22 h : 21 h pour 2 h refusé, le message dit 22 h",
  [reponse.statut, reponse.donnees.champs?.heureDebut],
  [422, "Le vélo rentrerait après 22 h : partez plus tôt, ou louez moins longtemps."],
);
await reglerLocation({ ...DEFAUT_LIBRE, dernierDepart: 21, retourAuPlusTard: 23 });
reponse = await devisComptoir(classiqueDuSoir.id, 21, 2);
verifier("retour réglé à 23 h : 21 h pour 2 h, comme en ligne, devis 200", [reponse.statut, reponse.donnees.libre], [200, true]);
reponse = await devisComptoir(classiqueDuSoir.id, 22, 1);
verifier("…22 h pour 1 h aussi", reponse.statut, 200);
reponse = await devisComptoir(classiqueDuSoir.id, 21, 3);
verifier("…21 h pour 3 h : refusé, le message dit 23 h", reponse.donnees.champs?.heureDebut, "Le vélo rentrerait après 23 h : partez plus tôt, ou louez moins longtemps.");
const venteDuSoir = {
  ...venteAModifier({ offre: "location-libre", nombrePersonnes: 1, dureeHeures: 1, dateDebut: mardiProche, dateFin: mardiProche, heureDebut: 18, heureFin: 19, sousTotalXof: 1000, remiseXof: 0, cautionXof: 5000, totalXof: 1000, lignes: [], paiements: [], client: { prenom: "Awa", nom: "Soir", email: "awa.soir@example.com", telephone: "" } }, "CLASSIQUE"),
};
const modifier = async (demande: Record<string, unknown>) => calculerModification(venteDuSoir, demande, await lireReglages(), aujourdhui());
verifier("modifier une vente : départ 21 h pour 2 h, retour 23 h réglé, accepté", (await modifier({ heureDebut: 21, dureeHeures: 2 })).ok, true);
await reglerLocation(DEFAUT_LIBRE);
verifier(
  "…retour remis à 22 h : refusé, le message dit 22 h",
  (await modifier({ heureDebut: 21, dureeHeures: 2 })).champs?.heureDebut,
  "Le vélo rentrerait après 22 h : partez plus tôt, ou louez moins longtemps.",
);
const premiumDuSoir = ((await depot.velosLibres(mardiProche, 10, 14)) as { id: string; gamme: string }[]).find((velo) => velo.gamme === "PREMIUM")!;
await reglerLocation({ ...DEFAUT_LIBRE, grille: { ...DEFAUT_LIBRE.grille, PREMIUM: sans(DEFAUT_LIBRE.grille.PREMIUM, 4) } });
reponse = await appeler(comptoir, "/api/admin/especes", { action: "devis", veloId: premiumDuSoir.id, offre: "location-libre", dureeHeures: 4, date: mardiProche, heureDebut: 10, codeParrainage: "" });
verifier(
  "Premium sans 4 h : le devis le dit sur la durée",
  [reponse.statut, reponse.donnees.champs?.dureeHeures],
  [422, "Pas de prix pour 4 h en Premium : choisissez une autre durée."],
);
const ventePremium = venteAModifier({ ...venteDuSoir, offre: "location-libre", lignes: [], paiements: [], client: venteDuSoir.client, dateDebut: mardiProche, dateFin: mardiProche, heureDebut: 10, heureFin: 11, dureeHeures: 1, nombrePersonnes: 1, sousTotalXof: 1500, remiseXof: 0, cautionXof: 5000, totalXof: 1500 }, "PREMIUM");
verifier(
  "modifier une vente Premium pour 4 h : le même motif",
  calculerModification(ventePremium, { dureeHeures: 4 }, await lireReglages(), aujourdhui()).champs?.dureeHeures,
  "Pas de prix pour 4 h en Premium : choisissez une autre durée.",
);
await reglerLocation(DEFAUT_LIBRE);

console.log(`\n${echecs === 0 ? "Tout est bon." : `${echecs} échec(s).`}`);
process.exit(echecs === 0 ? 0 : 1);
