// La location libre, fin de la revue du 29 novembre 2026 : le prix changé
// pendant le tunnel, une durée retirée au moment d'écrire, la location libre
// fermée pendant qu'une page est ouverte, les textes qui ne la proposent plus
// une fois fermée, et les horaires publics tirés des réglages. En mode
// démonstration : aucune base réelle, aucun paiement réel, aucun email réel.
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
const { POST: regler } = await charger("src/app/api/admin/reglages/route.ts");
const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");
const offres = await charger("src/data/offres.ts");
const { CODE_LOCATION_LIBRE, MESSAGE_LOCATION_LIBRE_FERMEE, motifRoadTripGamme, motifGroupeRoadTrip, horairesEnClair } = offres;
const { REGLAGES_LOCATION_LIBRE_PAR_DEFAUT: DEFAUT } = await charger("src/data/reglages.ts");
const { DureeNonTarifeeError } = await charger("src/lib/tarification.ts");

let echecs = 0;
const normaliser = (v: unknown) => JSON.stringify(v)?.replace(/[  ]/g, " ").replace(/⁠/g, "");
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = normaliser(obtenu) === normaliser(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${normaliser(obtenu)} au lieu de ${normaliser(attendu)}`}`);
};
const appeler = async (route: (r: Request) => Promise<Response>, url: string, corps: unknown, ip = "203.0.113.160") => {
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
// Des jours lointains, que l'historique de démonstration ne touche pas.
const SAMEDI = prochain(ajouterJours(aujourdhui(), 440), 6);

let numero = 0;
const location = (heureDebut: number, dureeHeures: number, gamme = "PREMIUM", extra: Record<string, unknown> = {}) => {
  numero += 1;
  return {
    gamme,
    offre: "location-libre",
    nombrePersonnes: 1,
    dureeHeures,
    dateDebut: SAMEDI,
    dateFin: SAMEDI,
    heureDebut,
    options: [],
    client: { prenom: "Awa", nom: `Fin ${numero}`, email: `fin.${numero}@example.com`, telephone: `+229 01 97 30 ${String(numero).padStart(2, "0")} 01` },
    moyenPaiement: "MTN_MONEY",
    cgvAcceptees: true,
    ...extra,
  };
};
const reserverLocation = (corps: unknown) => appeler(reserver, "/api/reservations", corps, `203.0.113.${170 + (numero % 60)}`);
const reglerLocation = (reglages: unknown) => appeler(regler, "/api/admin/reglages", { produit: "locationLibre", reglages });
type Palier = { heures: number; prixXof: number };
const avec = (paliers: Palier[], heures: number, prixXof: number) =>
  paliers.map((palier) => (palier.heures === heures ? { heures, prixXof } : palier));
const prixDe = (gamme: "CLASSIQUE" | "PREMIUM" | "PRESTIGE", heures: number) =>
  DEFAUT.grille[gamme].find((palier: Palier) => palier.heures === heures)!.prixXof;

console.log("\n— Le prix change pendant que le client est dans le tunnel");
const vu = { totalXof: prixDe("PREMIUM", 2), cautionXof: DEFAUT.cautionXof };
let r = await reserverLocation(location(10, 2, "PREMIUM", { attendu: vu }));
verifier("le prix vu est celui du moment : 201", r.statut, 201);
await reglerLocation({ ...DEFAUT, grille: { ...DEFAUT.grille, PREMIUM: avec(DEFAUT.grille.PREMIUM, 2, 4000) } });
r = await reserverLocation(location(12, 2, "PREMIUM", { attendu: vu }));
verifier("prix monté à 4 000 F depuis : refusé, 409 PRIX", [r.statut, r.donnees.code], [409, "PRIX"]);
verifier(
  "…le message dit le nouveau prix, et que rien n'est prélevé",
  r.donnees.erreur,
  `Le prix vient de changer : 4 000 FCFA au lieu de ${vu.totalXof.toLocaleString("fr-FR")} FCFA. Vérifiez le nouveau montant, puis validez de nouveau. Aucun montant n'a été prélevé.`,
);
verifier("…la réponse porte la grille du moment, que le tunnel reprend", r.donnees.locationLibre?.grille?.PREMIUM?.find((p: Palier) => p.heures === 2)?.prixXof, 4000);
verifier("…aucune réservation écrite à 12 h", ((await depot.velosLibres(SAMEDI, 12, 14)) as { gamme: string }[]).filter((v) => v.gamme === "PREMIUM").length > 0, true);
r = await reserverLocation(location(12, 2, "PREMIUM", { attendu: { ...vu, totalXof: 4000 } }));
const nouvelle = await depot.trouverReservationParReference(r.donnees.reference);
verifier("validé de nouveau au prix affiché : 201, enregistré à 4 000 F", [r.statut, nouvelle?.totalXof, r.donnees.totalXof], [201, 4000, 4000]);
await reglerLocation({ ...DEFAUT, cautionXof: 10000 });
r = await reserverLocation(location(15, 1, "PREMIUM", { attendu: { totalXof: prixDe("PREMIUM", 1), cautionXof: DEFAUT.cautionXof } }));
verifier("caution passée à 10 000 F depuis : refusé, 409 PRIX", [r.statut, r.donnees.code], [409, "PRIX"]);
verifier(
  "…le message dit la nouvelle caution",
  r.donnees.erreur,
  `La caution vient de changer : 10 000 FCFA au lieu de ${DEFAUT.cautionXof.toLocaleString("fr-FR")} FCFA, remise en espèces au départ. Vérifiez-la, puis validez de nouveau. Aucun montant n'a été prélevé.`,
);
await reglerLocation({ ...DEFAUT, cautionXof: 0 });
r = await reserverLocation(location(15, 1, "PREMIUM", { attendu: { totalXof: prixDe("PREMIUM", 1), cautionXof: DEFAUT.cautionXof } }));
verifier(
  "caution retirée depuis : le message le dit simplement",
  r.donnees.erreur,
  "Il n'y a plus de caution à laisser au départ : vérifiez votre réservation, puis validez de nouveau. Aucun montant n'a été prélevé.",
);
await reglerLocation(DEFAUT);
r = await reserverLocation(location(16, 1, "PREMIUM"));
verifier("une page d'avant, sans montant vu : le serveur fixe le prix, 201", r.statut, 201);

console.log("\n— Une durée retirée de la grille entre le contrôle et l'écriture");
const creerReservation = depot.creerReservation;
depot.creerReservation = async () => {
  throw new DureeNonTarifeeError(2);
};
r = await reserverLocation(location(18, 2, "PREMIUM"));
depot.creerReservation = creerReservation;
verifier(
  "422 sur la durée, avec la grille du moment, pas une erreur 500",
  [r.statut, r.donnees.champs?.dureeHeures, Boolean(r.donnees.locationLibre?.grille)],
  [422, "Cette durée n'est plus proposée pour cette gamme. Choisissez une autre durée. Aucun montant n'a été prélevé.", true],
);

console.log("\n— La location libre fermée pendant qu'une page est ouverte");
let jour = (await appeler(heures, "/api/disponibilite/heures", { date: SAMEDI, gamme: "PREMIUM" })).donnees;
verifier("ouverte : ouverte, pas fermée en ligne", [jour.ouverte, jour.fermeeEnLigne], [true, false]);
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: false });
jour = (await appeler(heures, "/api/disponibilite/heures", { date: SAMEDI, gamme: "PREMIUM" })).donnees;
verifier("fermée depuis le tableau de bord : le tunnel le sait (fermée en ligne), aucune heure", [jour.ouverte, jour.fermeeEnLigne, jour.parDuree["1"]], [false, true, []]);
r = await reserverLocation(location(10, 1, "PREMIUM"));
verifier("l'envoi est refusé, 403 FERME, rien de prélevé", [r.statut, r.donnees.code, r.donnees.erreur], [403, "FERME", `${MESSAGE_LOCATION_LIBRE_FERMEE} Aucun montant n'a été prélevé.`]);
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: true });

console.log("\n— Le journal ne garde que les vrais changements d'interrupteur");
const lignes = async (type: string) => ((await depot.listerJournal({ type })) as unknown[]).length;
const avantOuvrir = await lignes("interrupteur-location-libre");
r = await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: true });
verifier("ouvrir la location libre déjà ouverte : 200, aucune ligne de plus", [r.statut, (await lignes("interrupteur-location-libre")) - avantOuvrir], [200, 0]);
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: false });
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: false });
verifier("fermer deux fois de suite : une seule ligne", (await lignes("interrupteur-location-libre")) - avantOuvrir, 1);
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_LOCATION_LIBRE, actif: true });
verifier("rouvrir : une ligne de plus", (await lignes("interrupteur-location-libre")) - avantOuvrir, 2);
const { CODE_INTERRUPTEUR_OFFRES } = await charger("src/data/reglages-offres.ts");
const avantOffres = await lignes("interrupteur-offres");
await appeler(ouvrirOuFermer, "/api/admin/ouverture", { action: "creneau", code: CODE_INTERRUPTEUR_OFFRES, actif: false });
verifier("offres de groupe déjà fermées, refermées : aucune ligne", (await lignes("interrupteur-offres")) - avantOffres, 0);

console.log("\n— Les refus du road trip ne renvoient plus vers la location libre fermée");
verifier(
  "Classique le samedi, location libre ouverte : la phrase d'avant",
  motifRoadTripGamme("CLASSIQUE", SAMEDI),
  "Le road trip du samedi se fait en vélo Premium ou Prestige. En Classique, choisissez la location libre.",
);
verifier(
  "…fermée en ligne : plus de location libre dans la phrase",
  motifRoadTripGamme("CLASSIQUE", SAMEDI, false),
  "Le road trip du samedi se fait en vélo Premium ou Prestige.",
);
verifier(
  "groupe trop petit, fermée en ligne : le minimum, sans la location libre",
  motifGroupeRoadTrip(SAMEDI, 3, false),
  "Le road trip se fait en groupe de 10 personnes au moins, un vélo par personne.",
);
verifier(
  "…ouverte : la phrase d'avant, que le comptoir garde",
  motifGroupeRoadTrip(SAMEDI, 3),
  "Le road trip se fait en groupe de 10 personnes au moins, un vélo par personne. À moins de 10, choisissez la location libre.",
);

console.log("\n— Les textes du site, location libre fermée en ligne");
const { etapesLocation, questionsFrequentes } = await charger("src/data/contenus.ts");
const etape02 = (locationLibre: boolean) => (etapesLocation(locationLibre) as { numero: string; detail: string }[]).find((e) => e.numero === "02")!.detail;
verifier("étape 02, ouverte : « ou location libre à l'heure »", etape02(true).includes("ou location libre à l'heure"), true);
verifier("étape 02, fermée : plus de location libre", /location libre/i.test(etape02(false)), false);
const reponseDelai = (cautionXof: number, locationLibre: boolean) =>
  (questionsFrequentes(cautionXof, locationLibre) as { questions: { question: string; reponse: string }[] }[])
    .flatMap((groupe) => groupe.questions)
    .find((item) => item.question === "Combien de temps à l'avance faut-il réserver ?")!.reponse;
verifier("FAQ, ouverte : « se réserve à toute heure, même la nuit »", reponseDelai(5000, true).includes("La location libre se réserve à toute heure, même la nuit."), true);
verifier("FAQ, fermée : la phrase disparaît", reponseDelai(5000, false).includes("La location libre"), false);

console.log("\n— Les horaires publics, tirés des réglages");
verifier("week-end plus tôt : les deux horaires", horairesEnClair(DEFAUT), "Du lundi au vendredi 8 h - 22 h, samedi et dimanche dès 7 h");
verifier(
  "le même premier départ toute la semaine : « Tous les jours »",
  horairesEnClair({ ...DEFAUT, premierDepartWeekend: 8 }),
  "Tous les jours, 8 h - 22 h",
);
verifier(
  "un autre réglage : 9 h en semaine, 6 h le week-end, retour à 23 h",
  horairesEnClair({ ...DEFAUT, premierDepartSemaine: 9, premierDepartWeekend: 6, retourAuPlusTard: 23 }),
  "Du lundi au vendredi 9 h - 23 h, samedi et dimanche dès 6 h",
);
verifier(
  "une espace insécable avant chaque « h », jamais seule en bout de ligne",
  (horairesEnClair(DEFAUT) as string).match(/\d(\s)h/g)?.map((m) => m.charCodeAt(1)),
  [0x00a0, 0x00a0, 0x00a0],
);

console.log(`\n${echecs === 0 ? "Tout est bon." : `${echecs} échec(s).`}`);
process.exit(echecs === 0 ? 0 : 1);
