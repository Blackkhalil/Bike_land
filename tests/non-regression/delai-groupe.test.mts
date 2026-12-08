// Le délai entre le retour d'une location libre et le départ d'un groupe
// (demande de l'exploitant, 7 décembre 2026) : le réglage, la règle pure, et
// le dépôt de démonstration dans les deux sens (location puis groupe, groupe
// puis location), Padel bike à la minute, les offres de groupe, le
// calendrier, le comptoir, la modification d'une vente, le délai à zéro.
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

for (const nom of ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "ADMIN_PASSWORD", "REVALIDATION_SECRET", "SASPAY_API_KEY", "RESEND_API_KEY"]) {
  delete process.env[nom];
}
const projet = fileURLToPath(new URL("../../", import.meta.url));
const charger = (f: string) => import(pathToFileURL(join(projet, f)).href);
const reglagesData = await charger("src/data/reglages.ts");
const C = await charger("src/lib/db/contrat.ts");
const D = await charger("src/lib/disponibilite/index.ts");
const { lireReglages, enregistrerReglages } = await charger("src/lib/reglages.ts");
const { POST: disponibilite } = await charger("src/app/api/disponibilite/route.ts");
const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");

let echecs = 0;
const normaliser = (v: unknown) => JSON.stringify(v)?.replace(/[  ]/g, " ").replace(/⁠/g, "");
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = normaliser(obtenu) === normaliser(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${normaliser(obtenu)} au lieu de ${normaliser(attendu)}`}`);
};
const erreurDe = async (promesse: Promise<unknown>) => {
  try {
    await promesse;
    return null;
  } catch (erreur) {
    return erreur as Error;
  }
};

console.log("\n— Le réglage");
const DEFAUT = reglagesData.REGLAGES_LOCATION_LIBRE_PAR_DEFAUT;
const schema = reglagesData.schemaReglagesLocationLibre;
verifier("15 minutes par défaut", DEFAUT.delaiAvantGroupeMinutes, 15);
verifier("lu sans réglage enregistré : 15", (await lireReglages()).locationLibre.delaiAvantGroupeMinutes, 15);
const { delaiAvantGroupeMinutes: _sans, ...sansDelai } = DEFAUT;
void _sans;
verifier("absent d'une page ouverte avant ce réglage : 15", schema.parse(sansDelai).delaiAvantGroupeMinutes, 15);
verifier("0 et 60 acceptés", [schema.safeParse({ ...DEFAUT, delaiAvantGroupeMinutes: 0 }).success, schema.safeParse({ ...DEFAUT, delaiAvantGroupeMinutes: 60 }).success], [true, true]);
verifier(
  "61, -5 et 7,5 refusés, le message dit de 0 à 60",
  [61, -5, 7.5].map((delai) => schema.safeParse({ ...DEFAUT, delaiAvantGroupeMinutes: delai }).error?.errors[0]?.message),
  ["De 0 à 60 minutes.", "De 0 à 60 minutes.", "Délai en minutes entières."],
);

console.log("\n— La règle");
verifier(
  "la minute du départ : aucune pour la location, 8 h pour le road trip, 17 h 30 pour Padel bike réglé ainsi, 8 h 15 pour un groupe à la minute",
  [
    C.departDuGroupe({ offre: "location-libre", heureDebut: 8 }),
    C.departDuGroupe({ offre: "road-trip", heureDebut: 8 }),
    C.departDuGroupe({ offre: "padel-bike", heureDebut: 17, depart: "17:30" }),
    C.departDuGroupe({ offre: "road-trip-groupe", heureDebut: 8, minuteDebut: 495, depart: "08:15" }),
  ],
  [null, 480, 1050, 495],
);
const J = "2027-03-10";
const loc = (heureDebut: number, heureFin: number, jour = J) => ({ debut: jour, fin: jour, heureDebut, heureFin, departGroupe: null });
const grp = (depart: number, heureFin: number, minutes = false) => ({
  debut: J,
  fin: J,
  heureDebut: Math.floor(depart / 60),
  heureFin,
  ...(minutes ? { minuteDebut: depart, minuteFin: depart + 60 } : {}),
  departGroupe: depart,
});
verifier(
  "une location de 7 h à 8 h et un groupe parti à 8 h : 15 minutes manquent ; rendue à 7 h, non",
  [C.delaiAvantGroupeManque(loc(7, 8), grp(480, 11), 15), C.delaiAvantGroupeManque(loc(6, 7), grp(480, 11), 15)],
  [true, false],
);
verifier(
  "un groupe à 8 h 15 : 15 minutes pile, ça passe ; à 8 h 10, non",
  [C.delaiAvantGroupeManque(loc(7, 8), grp(495, 10, true), 15), C.delaiAvantGroupeManque(loc(7, 8), grp(490, 10, true), 15)],
  [false, true],
);
verifier(
  "Padel bike à 17 h 30 après une location rendue à 17 h : 30 minutes, ça passe",
  C.delaiAvantGroupeManque(loc(16, 17), grp(1050, 21), 15),
  false,
);
verifier(
  "dans les deux sens, et jamais entre deux locations, deux groupes, deux jours, ni à zéro minute",
  [
    C.delaiAvantGroupeManque(grp(480, 11), loc(7, 8), 15),
    C.delaiAvantGroupeManque(loc(7, 8), loc(8, 9), 15),
    C.delaiAvantGroupeManque(grp(420, 8), grp(480, 11), 15),
    C.delaiAvantGroupeManque(loc(7, 8, "2027-03-09"), grp(480, 11), 15),
    C.delaiAvantGroupeManque(loc(7, 8), grp(480, 11), 0),
  ],
  [true, false, false, false, false],
);
verifier(
  "les heures qui se recouvrent gênent toujours ; un groupe rentré à 11 h laisse louer à 11 h",
  [C.creneauxDuVeloSeGenent(loc(10, 12), grp(480, 11), 0), C.creneauxDuVeloSeGenent(grp(480, 11), loc(11, 12), 15)],
  [true, false],
);
verifier(
  "vus de la location : un groupe à 8 h prend le vélo dès 7 h, Padel bike à 17 h 30 dès 17 h, une location reste telle quelle",
  C.creneauxVusDeLaLocation(
    [
      { debut: J, fin: J, heureDebut: 8, heureFin: 11, departGroupe: 480 },
      { debut: J, fin: J, heureDebut: 17, heureFin: 21, departGroupe: 1050 },
      { debut: J, fin: J, heureDebut: 12, heureFin: 14 },
    ],
    15,
  ).map((c: { heureDebut: number }) => c.heureDebut),
  [7, 17, 12],
);
const seuleHeure7 = { premierDepartSemaine: 7, premierDepartWeekend: 7, dernierDepart: 7, retourAuPlusTard: 22 };
const groupe8h = [{ debut: J, fin: J, heureDebut: 8, heureFin: 22, departGroupe: 480 }];
verifier(
  "le catalogue : une seule heure, 7 h, avant un groupe à 8 h, libre sans délai, prise avec 15 minutes",
  [
    C.resteUneHeureLibre(groupe8h, J, J, seuleHeure7),
    C.resteUneHeureLibre(groupe8h, J, J, { ...seuleHeure7, delaiAvantGroupeMinutes: 0 }),
    C.resteUneHeureLibre(groupe8h, J, J, { ...seuleHeure7, delaiAvantGroupeMinutes: 15 }),
  ],
  [true, true, false],
);
const veloParc = (id: string) => ({ id, nom: id, gamme: "CLASSIQUE", statut: "DISPONIBLE" });
const lignesParc = [
  { veloId: "a", heureDebut: 10, heureFin: 12, location: true },
  { veloId: "b", heureDebut: 10, heureFin: 12, location: false },
];
verifier(
  "le parc des groupes : la location garde son vélo jusqu'à 12 h 15, un groupe non ; à zéro, 12 h",
  [15, 0].map((delai) =>
    (D.construireParcDuJour(J, [veloParc("a"), veloParc("b")], new Set(), lignesParc, delai).occupations as { veloId: string; finMinute: number }[])
      .sort((x, y) => x.veloId.localeCompare(y.veloId))
      .map((o) => `${o.veloId} ${o.finMinute}`),
  ),
  [["a 735", "b 720"], ["a 720", "b 720"]],
);
verifier(
  "l'écran du comptoir : une location de 7 h à 8 h devant un groupe à 8 h, un départ en groupe à 10 h derrière une location rendue à 10 h",
  [
    C.creneauPrisGene({ offre: "location-libre", date: J, heureDebut: 7, heureFin: 8 }, { debut: J, fin: J, heureDebut: 8, heureFin: 11, departGroupe: 480 }, 15),
    C.creneauPrisGene({ offre: "location-libre", date: J, heureDebut: 7, heureFin: 8 }, { debut: J, fin: J, heureDebut: 8, heureFin: 11, departGroupe: 480 }, 0),
    C.creneauPrisGene({ offre: "gbashi-bike", date: J, heureDebut: 10, heureFin: 13 }, { debut: J, fin: J, heureDebut: 8, heureFin: 10 }, 15),
    C.creneauPrisGene({ offre: "padel-bike", date: J, heureDebut: 17, heureFin: 21, depart: "17:30" }, { debut: J, fin: J, heureDebut: 16, heureFin: 17 }, 15),
  ],
  [true, false, true, false],
);

console.log("\n— En démonstration : une location, puis un groupe sur le même vélo");
// Un jour lointain, hors de l'historique de démonstration, et des vélos
// libres toute la journée.
const jour = ajouterJours(aujourdhui(), 47);
const libresDuJour = (await depot.velosLibres(jour, 0, 24)) as { id: string; gamme: string; nom: string }[];
const [X, Y, Z, W, V] = libresDuJour;
let numero = 0;
const auComptoir = (autre: Record<string, unknown>) => {
  numero += 1;
  return depot.creerReservation({
    dateDebut: jour,
    dateFin: jour,
    options: [],
    nombrePersonnes: 1,
    client: { prenom: "Essai", nom: "Delai", email: `delai-${numero}@example.com`, telephone: "+229 01 97 00 00 00" },
    moyenPaiement: "ESPECES",
    cgvAcceptees: true,
    encaissement: { par: "Essai", reference: `ESP-DELAI-${numero}` },
    ...autre,
  });
};
const locationSur = (velo: { id: string }, heureDebut: number, dureeHeures: number) =>
  auComptoir({ offre: "location-libre", veloId: velo.id, heureDebut, dureeHeures });
const gbashiSur = (velo: { id: string }, heureDebut: number) => auComptoir({ offre: "gbashi-bike", veloId: velo.id, heureDebut });

verifier("cinq vélos libres toute la journée", libresDuJour.length >= 5, true);
await locationSur(X, 8, 2);
verifier(
  "le vélo loué de 8 h à 10 h : pas libre pour un groupe à 10 h, libre sans la formule (l'ancien calcul)",
  [
    await depot.estDisponible(X.id, jour, jour, 10, 13, "gbashi-bike"),
    await depot.estDisponible(X.id, jour, jour, 10, 13),
    ((await depot.velosLibres(jour, 10, 13, "gbashi-bike")) as { id: string }[]).some((v) => v.id === X.id),
    ((await depot.velosLibres(jour, 10, 13, "location-libre")) as { id: string }[]).some((v) => v.id === X.id),
  ],
  [false, true, false, true],
);
verifier("Gbashi bike au comptoir sur ce vélo à 10 h : refusé", (await erreurDe(gbashiSur(X, 10)))?.name, "ConflitDisponibiliteError");
verifier(
  "à 11 h, une heure après le retour : accepté",
  ((await gbashiSur(X, 11)) as { reservation: { statut: string } }).reservation.statut,
  "CONFIRMEE",
);

console.log("\n— Un groupe, puis une location sur le même vélo");
await gbashiSur(Y, 14);
const dispo = async (corps: Record<string, unknown>) =>
  (
    await disponibilite(
      new Request("http://localhost/api/disponibilite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateDebut: jour, dateFin: jour, ...corps }),
      }),
    )
  ).json();
verifier(
  "le vélo part en groupe à 14 h : pas libre pour une location de 12 h à 14 h, libre de 12 h à 13 h",
  [
    await depot.estDisponible(Y.id, jour, jour, 12, 14, "location-libre"),
    await depot.estDisponible(Y.id, jour, jour, 12, 13, "location-libre"),
    (await dispo({ veloId: Y.id, offre: "location-libre", heureDebut: 12, heureFin: 14 })).disponible,
    (await dispo({ veloId: Y.id, heureDebut: 12, heureFin: 14 })).disponible,
  ],
  [false, true, false, true],
);
verifier("une location au comptoir de 12 h à 14 h sur ce vélo : refusée", (await erreurDe(locationSur(Y, 12, 2)))?.name, "ConflitDisponibiliteError");
verifier("de 12 h à 13 h : acceptée", ((await locationSur(Y, 12, 1)) as { reservation: { statut: string } }).reservation.statut, "CONFIRMEE");
verifier(
  "son calendrier : le groupe porte la minute de son départ, la location non",
  ((await depot.periodesIndisponibles(Y.id)) as { debut: string; heureDebut: number; departGroupe?: number }[])
    .filter((c) => c.debut === jour)
    .map((c) => [c.heureDebut, c.departGroupe ?? null]),
  [
    [12, null],
    [14, 840],
  ],
);

console.log("\n— Padel bike, à la minute réglée");
await locationSur(Z, 17, 1);
const padelAvant = (await lireReglages()).padel;
verifier(
  "rendu à 18 h, Padel bike part à 18 h 30 : le vélo lui reste",
  ((await depot.velosLibres(jour, 18, 23, "padel-bike")) as { id: string }[]).some((v) => v.id === Z.id),
  true,
);
await enregistrerReglages("padel", { ...padelAvant, depart: "18:10", retour: "22:10" });
verifier(
  "Padel bike réglé à 18 h 10 : 10 minutes seulement, le vélo ne lui est plus proposé",
  ((await depot.velosLibres(jour, 18, 23, "padel-bike")) as { id: string }[]).some((v) => v.id === Z.id),
  false,
);
await enregistrerReglages("padel", padelAvant);

console.log("\n— Les offres de groupe, à la minute");
const parc = (await depot.parcDuJour(jour)) as { occupations: { veloId: string; debutMinute: number; finMinute: number }[] };
verifier(
  "le parc compte la location de 8 h à 10 h jusqu'à 10 h 15",
  parc.occupations.filter((o) => o.veloId === X.id).map((o) => [o.debutMinute, o.finMinute]),
  [
    [480, 615],
    [660, 840],
  ],
);
verifier(
  "un groupe à 10 h n'a pas ce vélo ; il ne l'aurait pas à 10 h 15 non plus (Gbashi bike à 11 h)",
  [D.velosLibresSurCreneau(parc, { debutMinute: 600, finMinute: 630 }).ids.includes(X.id), D.velosLibresSurCreneau(parc, { debutMinute: 615, finMinute: 645 }).ids.includes(X.id)],
  [false, true],
);

console.log("\n— Modifier une vente au comptoir");
await gbashiSur(V, 10);
const aModifier = ((await locationSur(V, 7, 1)) as { reservation: { reference: string; totalXof: number } }).reservation;
const modifiee = await depot.modifierVenteEspeces(aModifier.reference, {
  heureDebut: 9,
  dureeHeures: 1,
  totalAttenduXof: aModifier.totalXof,
  nouveauTotalXof: aModifier.totalXof,
  par: "admin (Essai)",
});
verifier(
  "la location de 7 h déplacée à 9 h (retour 10 h, le groupe part à 10 h) : elle quitte ce vélo",
  modifiee.ok ? [true, modifiee.reservation.lignes.some((l: { veloId: string }) => l.veloId === V.id)] : [false, modifiee.raison],
  [true, false],
);

console.log("\n— Le délai à zéro : comme avant");
const locationAvant = (await lireReglages()).locationLibre;
await enregistrerReglages("locationLibre", { ...locationAvant, delaiAvantGroupeMinutes: 0 });
// Un vélo encore libre toute la journée : selon le jour où le test tourne,
// la vente modifiée plus haut a pu partir sur W (constaté le 8 décembre 2026).
const libresMaintenant = (await depot.velosLibres(jour, 0, 24)) as { id: string; gamme: string }[];
const aZero = libresMaintenant.find((v) => v.id === W.id) ?? libresMaintenant.find((v) => v.gamme === W.gamme) ?? libresMaintenant[0];
await locationSur(aZero, 8, 2);
verifier(
  "rendu à 10 h, le vélo repart à 10 h avec Gbashi bike",
  ((await gbashiSur(aZero, 10)) as { reservation: { statut: string } }).reservation.statut,
  "CONFIRMEE",
);
await enregistrerReglages("locationLibre", locationAvant);
verifier("le réglage remis à 15 minutes", (await lireReglages()).locationLibre.delaiAvantGroupeMinutes, 15);

console.log(echecs === 0 ? "\nTout est bon." : `\n${echecs} échec(s).`);
process.exit(echecs ? 1 : 0);
