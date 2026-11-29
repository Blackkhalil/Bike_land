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

console.log(`\n${echecs === 0 ? "Tout est bon." : `${echecs} échec(s).`}`);
process.exit(echecs === 0 ? 0 : 1);
