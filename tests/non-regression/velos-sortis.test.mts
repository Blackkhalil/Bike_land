// « Vélos disponibles » au tableau de bord : un vélo n'en sort que s'il est
// dehors en ce moment (demande du responsable, 30 novembre 2026). Deux
// locations libres du matin, rendues, laissaient « 14 sur 17 » alors que
// les 17 vélos étaient au dépôt.
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

for (const nom of ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "ADMIN_PASSWORD", "REVALIDATION_SECRET", "SASPAY_API_KEY", "RESEND_API_KEY"]) {
  delete process.env[nom];
}
const projet = fileURLToPath(new URL("../../", import.meta.url));
const charger = (f: string) => import(pathToFileURL(join(projet, f)).href);
const { calculerStatistiques, estSortieEnCeMoment } = await charger("src/lib/statistiques.ts");
const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");

let echecs = 0;
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${JSON.stringify(obtenu)} au lieu de ${JSON.stringify(attendu)}`}`);
};

console.log("— La règle, le lundi 30 novembre à 10 h");
const ici = { date: "2026-11-30", heure: 10 };
const resa = (statut: string, dateDebut: string, dateFin: string, heureDebut: number, heureFin: number) =>
  estSortieEnCeMoment({ statut, dateDebut, dateFin, heureDebut, heureFin }, ici);
verifier("terminée ce matin (8 h - 9 h) : rentrée", resa("TERMINEE", "2026-11-30", "2026-11-30", 8, 9), false);
verifier("terminée pendant son créneau (9 h - 11 h) : rentrée", resa("TERMINEE", "2026-11-30", "2026-11-30", 9, 11), false);
verifier("confirmée, créneau en cours (9 h - 11 h) : dehors", resa("CONFIRMEE", "2026-11-30", "2026-11-30", 9, 11), true);
verifier("confirmée, départ à 10 h pile : dehors", resa("CONFIRMEE", "2026-11-30", "2026-11-30", 10, 12), true);
verifier("confirmée, retour à 10 h pile : rentrée", resa("CONFIRMEE", "2026-11-30", "2026-11-30", 8, 10), false);
verifier("confirmée ce soir (17 h - 20 h) : encore au dépôt", resa("CONFIRMEE", "2026-11-30", "2026-11-30", 17, 20), false);
verifier("confirmée demain : au dépôt", resa("CONFIRMEE", "2026-12-01", "2026-12-01", 9, 11), false);
verifier("confirmée hier : au dépôt", resa("CONFIRMEE", "2026-11-29", "2026-11-29", 9, 11), false);
verifier("départ enregistré hier, pas de retour : dehors", resa("EN_COURS", "2026-11-29", "2026-11-29", 9, 11), true);
verifier("départ enregistré, créneau de ce soir : dehors", resa("EN_COURS", "2026-11-30", "2026-11-30", 17, 20), true);
verifier("annulée : au dépôt", resa("ANNULEE", "2026-11-30", "2026-11-30", 9, 11), false);
verifier("en attente de paiement : au dépôt", resa("EN_ATTENTE_PAIEMENT", "2026-11-30", "2026-11-30", 9, 11), false);
verifier("sur plusieurs jours, jour du milieu : dehors", resa("CONFIRMEE", "2026-11-29", "2026-12-01", 14, 18), true);
verifier("sur plusieurs jours, avant le départ du premier jour : au dépôt", resa("CONFIRMEE", "2026-11-30", "2026-12-01", 14, 18), false);
verifier("sur plusieurs jours, dernier jour avant le retour : dehors", resa("CONFIRMEE", "2026-11-28", "2026-11-30", 14, 18), true);

console.log("\n— Le tableau de bord");
const jour = aujourdhui();
const velos = await depot.listerVelos();
const modele = (await depot.listerReservations()).find(
  (r: { lignes: unknown[]; paiements: unknown[] }) => r.lignes.length > 0 && r.paiements.length > 0,
);
let numero = 0;
const copie = (statut: string, veloIds: string[], dateDebut: string, heureDebut: number, heureFin: number) => {
  numero += 1;
  const r = structuredClone(modele);
  return {
    ...r,
    id: `essai-${numero}`,
    reference: `BL-ESSAI${numero}`,
    statut,
    dateDebut,
    dateFin: dateDebut,
    heureDebut,
    heureFin,
    lignes: veloIds.map((veloId) => ({ ...r.lignes[0], veloId })),
  };
};
// Avant ou après la fusion des corrections de l'audit, qui retirent le
// paramètre clients de calculerStatistiques.
const disponibles = (reservations: unknown[]) => {
  const periode = { debut: jour, fin: jour, libelle: "Aujourd'hui" };
  const stats = calculerStatistiques.length >= 4
    ? calculerStatistiques(reservations, velos, [], periode)
    : calculerStatistiques(reservations, velos, periode);
  return stats.velosDisponibles;
};
const [a, b, c, d] = velos.filter((v: { statut: string }) => v.statut !== "MAINTENANCE").map((v: { id: string }) => v.id);
const base = disponibles([]);
verifier("deux locations du jour, rendues (3 vélos) : aucun vélo en moins", disponibles([
  copie("TERMINEE", [a], jour, 0, 1),
  copie("TERMINEE", [b, c], jour, 0, 1),
]), base);
verifier("une location du jour dont le départ est enregistré : un vélo en moins", disponibles([copie("EN_COURS", [d], jour, 0, 24)]), base - 1);
verifier("une location confirmée sur toute la journée : un vélo en moins", disponibles([copie("CONFIRMEE", [a], jour, 0, 24)]), base - 1);
verifier("une location confirmée pour demain : aucun vélo en moins", disponibles([copie("CONFIRMEE", [a], ajouterJours(jour, 1), 0, 24)]), base);

console.log(echecs ? `\n${echecs} échec(s)` : "\nTout est bon.");
if (echecs) process.exitCode = 1;
