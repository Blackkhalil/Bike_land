// Les points restants de la location libre (vérification du 30 novembre
// 2026) : une caution réglée à 0 F, une durée retirée ou une heure hors des
// bornes pendant le paiement, les durées en clair, et la FAQ quand elle est
// fermée en ligne. Rien n'est envoyé : les emails sont interceptés.
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

for (const nom of ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "ADMIN_PASSWORD", "REVALIDATION_SECRET", "SASPAY_API_KEY", "RESEND_API_KEY"]) {
  delete process.env[nom];
}
process.env.BIKELAND_ROLE = "admin";
const projet = fileURLToPath(new URL("../../", import.meta.url));
const charger = (f: string) => import(pathToFileURL(join(projet, f)).href);
const { POST: reserver } = await charger("src/app/api/reservations/route.ts");
const { POST: regler } = await charger("src/app/api/admin/reglages/route.ts");
const { depot } = await charger("src/lib/db/index.ts");
const { ajouterJours, aujourdhui } = await charger("src/lib/dates.ts");
const { dureesEnClair } = await charger("src/data/offres.ts");
const { questionsFrequentes } = await charger("src/data/contenus.ts");
const { REGLAGES_LOCATION_LIBRE_PAR_DEFAUT: DEFAUT } = await charger("src/data/reglages.ts");

let echecs = 0;
const normaliser = (v: unknown) => JSON.stringify(v)?.replace(/[  ]/g, " ");
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = normaliser(obtenu) === normaliser(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${normaliser(obtenu)} au lieu de ${normaliser(attendu)}`}`);
};
const appeler = async (route: (r: Request) => Promise<Response>, url: string, corps: unknown, ip: string) => {
  const reponse = await route(
    new Request(`http://localhost${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(corps),
    }),
  );
  return { statut: reponse.status, donnees: await reponse.json() };
};
const reglerLocation = (reglages: unknown) =>
  appeler(regler, "/api/admin/reglages", { produit: "locationLibre", reglages }, "203.0.113.240");

// Un mardi lointain, que l'historique de démonstration ne touche pas.
let MARDI = ajouterJours(aujourdhui(), 450);
while (new Date(`${MARDI}T12:00:00Z`).getUTCDay() !== 2) MARDI = ajouterJours(MARDI, 1);
let numero = 0;
const reserverLocation = (heureDebut: number, dureeHeures: number) => {
  numero += 1;
  return appeler(
    reserver,
    "/api/reservations",
    {
      gamme: "PREMIUM",
      offre: "location-libre",
      nombrePersonnes: 1,
      dureeHeures,
      dateDebut: MARDI,
      dateFin: MARDI,
      heureDebut,
      options: [],
      client: { prenom: "Awa", nom: `Reste ${numero}`, email: `reste.${numero}@example.com`, telephone: `+229 01 97 31 ${String(numero).padStart(2, "0")} 01` },
      moyenPaiement: "MTN_MONEY",
      cgvAcceptees: true,
    },
    `203.0.113.${241 + numero}`,
  );
};

console.log("— Les refus pendant le paiement disent que rien n'a été prélevé");
await reglerLocation({
  ...DEFAUT,
  grille: { ...DEFAUT.grille, PREMIUM: DEFAUT.grille.PREMIUM.filter((palier: { heures: number }) => palier.heures < 4) },
});
let r = await reserverLocation(9, 4);
verifier(
  "Premium 4 h retirée de la grille : 422, rien de prélevé, la grille du moment",
  [r.statut, r.donnees.erreur, r.donnees.locationLibre?.grille.PREMIUM.map((palier: { heures: number }) => palier.heures)],
  [422, "Cette durée n'est plus proposée pour cette gamme. Choisissez une autre durée. Aucun montant n'a été prélevé.", [1, 2, 3]],
);
await reglerLocation({ ...DEFAUT, dernierDepart: 18, retourAuPlusTard: 20 });
r = await reserverLocation(19, 1);
verifier(
  "19 h alors que le dernier départ est passé à 18 h : 422, rien de prélevé",
  [r.statut, r.donnees.erreur, r.donnees.champs?.heureDebut === r.donnees.erreur],
  [422, "Cette heure de départ n'est pas proposée : ce jour-là, départs de 8 h à 18 h, vélo rendu à 20 h au plus tard. Aucun montant n'a été prélevé.", true],
);

console.log("\n— Les durées en clair");
verifier("de 1 à 4 heures", dureesEnClair(DEFAUT.grille.CLASSIQUE), "de 1 à 4 heures");
verifier("toutes gammes confondues, dans le désordre", dureesEnClair([{ heures: 1 }, { heures: 3 }, { heures: 1 }, { heures: 2 }]), "de 1 à 3 heures");
verifier("une seule durée : « une heure »", dureesEnClair([{ heures: 1 }]), "une heure");
verifier("une case vidée au milieu : « 1, 2 ou 4 heures »", dureesEnClair([{ heures: 1 }, { heures: 2 }, { heures: 4 }]), "1, 2 ou 4 heures");
verifier("deux durées qui ne se suivent pas : « 1 ou 3 heures »", dureesEnClair([{ heures: 3 }, { heures: 1 }]), "1 ou 3 heures");

console.log("\n— La FAQ sur la caution");
const reponseCaution = (cautionXof: number, locationLibre: boolean) =>
  (questionsFrequentes(cautionXof, locationLibre) as { questions: { question: string; reponse: string }[] }[])
    .flatMap((groupe) => groupe.questions)
    .find((item) => item.question === "Une caution est-elle demandée ?")!.reponse;
verifier(
  "ouverte : le montant réglé",
  reponseCaution(5000, true).endsWith(`du début à la fin. Pour la location libre, oui : ${(5000).toLocaleString("fr-FR")} FCFA en espèces, rendus au retour du vélo.`),
  true,
);
verifier("ouverte, caution à 0 F : « non plus »", reponseCaution(0, true).endsWith("Pour la location libre non plus, pour le moment."), true);
verifier("fermée en ligne : ni montant, ni location libre", [reponseCaution(5000, false).endsWith("du début à la fin."), /location libre/i.test(reponseCaution(5000, false))], [true, false]);

console.log("\n— Une caution réglée à 0 F");
await reglerLocation({ ...DEFAUT, cautionXof: 0 });
r = await reserverLocation(14, 2);
const sansCaution = await depot.trouverReservationParReference(r.donnees.reference);
verifier("location libre de 2 h : 201, sans caution", [r.statut, sansCaution?.cautionXof], [201, 0]);
await reglerLocation(DEFAUT);

process.env.RESEND_API_KEY = "cle-factice-test-local";
const envois: { sujet: string; html: string; texte: string }[] = [];
globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
  const corps = JSON.parse(String(init?.body));
  envois.push({ sujet: corps.subject, html: corps.html, texte: corps.text });
  return new Response(JSON.stringify({ id: "test" }), { status: 200 });
}) as typeof fetch;
const email = await charger("src/lib/email.ts");
const lien = "https://bike-land.vercel.app/reservation/jeton";
const avecCaution = { ...sansCaution, cautionXof: 5000 };
await email.envoyerConfirmation(sansCaution, lien);
await email.envoyerRappel(sansCaution, lien);
await email.envoyerNotificationAdmin(sansCaution);
await email.envoyerConfirmation(avecCaution, lien);
await email.envoyerNotificationAdmin(avecCaution);
const [confirmation, rappel, equipe, confirmationAvec, equipeAvec] = envois.map((envoi) => ({
  ...envoi,
  tout: `${envoi.texte}\n${envoi.html}`.replace(/&#39;/g, "'"),
}));
verifier("confirmation : pas un mot sur une caution", /caution/i.test(confirmation.tout), false);
verifier("confirmation : la pièce d'identité et l'engagement restent", [confirmation.tout.includes("Une pièce d'identité (CIP)"), confirmation.tout.includes("engagement de restitution")], [true, true]);
verifier("rappel de la veille : pas un mot sur une caution", /caution/i.test(rappel.tout), false);
verifier("rappel de la veille : la pièce d'identité reste", rappel.tout.includes("Une pièce d'identité (CIP)"), true);
verifier("équipe : la pièce d'identité et l'engagement à réclamer", /À réclamer au départ\s: pièce d'identité et engagement signé\./.test(equipe.tout), true);
verifier("équipe : ni coco ni eau à prévoir, ni caution", [/coco|\beau/i.test(equipe.tout), /caution/i.test(equipe.tout)], [false, false]);
verifier("avec une caution, le client la lit toujours", /Une caution de 5\s000\sFCFA en espèces/.test(confirmationAvec.tout), true);
verifier("…et l'équipe aussi", /À réclamer au départ\s: pièce d'identité, engagement signé et caution de 5\s000\sFCFA en espèces\./.test(equipeAvec.tout), true);

console.log(echecs ? `\n${echecs} échec(s)` : "\nTout est bon.");
if (echecs) process.exitCode = 1;
