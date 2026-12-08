// Le test de SasPay doit passer avant même que le site connaisse le nouveau
// secret. Constaté le 8 décembre 2026 : à la création d'un webhook, SasPay
// vérifie l'adresse par une notification signée avec le secret qu'il vient de
// créer. Le site, qui ne le connaissait pas encore, répondait 401, et SasPay
// refusait l'adresse (« Cet endpoint webhook ne répond pas correctement »).
//
// On vérifie :
//  - tout ce qui n'est pas un paiement est accusé en 200, signé ou non, sans
//    rien toucher ni appeler SasPay ;
//  - le journal du serveur dit quoi faire quand la signature n'est pas reconnue ;
//  - un paiement exige toujours la bonne signature, et un paiement bien signé
//    suit son chemin habituel ;
//  - sans secret configuré, tout reste refusé.
import { createHmac } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

for (const nom of ["DATABASE_URL", "VERCEL_ENV", "BIKELAND_ROLE"]) delete process.env[nom];
process.env.SASPAY_API_KEY = "sk_test_factice";
process.env.SASPAY_WEBHOOK_SECRET = "secret-webhook-de-test";

// Rien ne sort de la machine : SasPay répond « paiement inconnu ».
const appelsReseau: string[] = [];
globalThis.fetch = (async (url: unknown) => {
  appelsReseau.push(String(url));
  return new Response("{}", { status: 404 });
}) as typeof fetch;

const avertissements: string[] = [];
const infos: string[] = [];
console.warn = (...morceaux: unknown[]) => void avertissements.push(morceaux.join(" "));
console.info = (...morceaux: unknown[]) => void infos.push(morceaux.join(" "));
console.error = () => {};

const projet = fileURLToPath(new URL("../../", import.meta.url));
const { POST: webhook } = await import(pathToFileURL(join(projet, "src/app/api/paiement/webhook/route.ts")).href);

let echecs = 0;
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${JSON.stringify(obtenu)} au lieu de ${JSON.stringify(attendu)}`}`);
};

const envoyer = async (corps: unknown, signature?: { secret: string; decalage?: number }) => {
  const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
  const entetes: Record<string, string> = { "Content-Type": "application/json" };
  if (signature) {
    const horodatage = String(Math.floor(Date.now() / 1000) + (signature.decalage ?? 0));
    entetes["x-webhook-timestamp"] = horodatage;
    entetes["x-webhook-signature"] = createHmac("sha256", signature.secret).update(`${horodatage}.${texte}`).digest("hex");
  }
  const reponse: Response = await webhook(
    new Request("http://localhost/api/paiement/webhook", { method: "POST", headers: entetes, body: texte }),
  );
  return { statut: reponse.status, donnees: (await reponse.json()) as Record<string, unknown> };
};

const BON = { secret: "secret-webhook-de-test" };
const NOUVEAU = { secret: "nouveau-secret-pas-encore-en-place" };

console.log("\n— Le test de SasPay, signé avec un secret que le site ne connaît pas encore");
let r = await envoyer({ event: "webhook.test", data: { message: "Test" } }, NOUVEAU);
verifier("accusé en 200, rien de confirmé", [r.statut, r.donnees.recu, r.donnees.confirme, r.donnees.raison], [200, true, false, "hors-sujet"]);
verifier(
  "le journal du serveur dit de mettre le nouveau secret",
  avertissements.some((ligne) => ligne.includes("« webhook.test »") && ligne.includes("SASPAY_WEBHOOK_SECRET")),
  true,
);
r = await envoyer({ event: "webhook.test" });
verifier("sans aucune signature : accusé aussi", r.statut, 200);
r = await envoyer({ event: "webhook.test" }, { secret: BON.secret, decalage: -3600 });
verifier("bon secret, horodatage d'il y a une heure : accusé aussi", r.statut, 200);
r = await envoyer({ event: "settlement.success", data: { id: "retrait_1" } }, NOUVEAU);
verifier("un retrait mal signé : accusé, ignoré", [r.statut, r.donnees.raison], [200, "hors-sujet"]);
r = await envoyer({ data: {} }, NOUVEAU);
verifier("sans type d'événement : accusé, ignoré", r.statut, 200);
r = await envoyer({ event: 123 }, NOUVEAU);
verifier("type d'événement qui n'est pas un texte : accusé, sans plantage", r.statut, 200);
avertissements.length = 0;
await envoyer({ event: "webhook.test\nfaux journal" }, NOUVEAU);
verifier("un type d'événement bizarre ne casse pas la ligne du journal", avertissements.length === 1 && !avertissements[0].includes("\n"), true);

console.log("\n— Le même test avec le bon secret");
const infosAvant = infos.length;
r = await envoyer({ event: "webhook.test", data: {} }, BON);
verifier("accusé en 200", [r.statut, r.donnees.raison], [200, "hors-sujet"]);
verifier("le journal du serveur dit « signature valide »", infos.slice(infosAvant).some((ligne) => ligne.includes("signature valide")), true);

console.log("\n— Un paiement exige toujours la bonne signature");
r = await envoyer({ event: "transaction.success", data: { id: "pay_x", metadata: { reference: "BL-ESSAI1" } } }, NOUVEAU);
verifier("signé avec un autre secret : 401", [r.statut, r.donnees.erreur], [401, "Signature invalide."]);
r = await envoyer({ event: "transaction.success", data: { id: "pay_x" } });
verifier("sans signature : 401", r.statut, 401);
r = await envoyer({ event: "transaction.success", data: { id: "pay_x" } }, { secret: BON.secret, decalage: -3600 });
verifier("bon secret mais horodatage périmé : 401", r.statut, 401);
r = await envoyer({ event: "transaction.failed", data: { id: "pay_x" } }, NOUVEAU);
verifier("un échec de paiement mal signé : 401 aussi", r.statut, 401);
r = await envoyer("{pas du json", NOUVEAU);
verifier("corps illisible mal signé : 401", r.statut, 401);
r = await envoyer("{pas du json", BON);
verifier("corps illisible bien signé : 400", r.statut, 400);
verifier("aucun appel à SasPay jusqu'ici", appelsReseau.length, 0);

console.log("\n— Un paiement bien signé suit son chemin habituel");
r = await envoyer({ event: "transaction.success", data: {} }, BON);
verifier("sans identifiant de paiement : 400", r.statut, 400);
r = await envoyer({ event: "transaction.success", data: { id: "pay_inconnu" } }, BON);
verifier(
  "paiement inconnu : redemandé à SasPay, accusé « introuvable »",
  [r.statut, r.donnees.raison, appelsReseau.some((url) => url.includes("/payments/pay_inconnu/verify/"))],
  [200, "introuvable", true],
);

console.log("\n— Sans secret configuré, tout reste refusé");
delete process.env.SASPAY_WEBHOOK_SECRET;
r = await envoyer({ event: "webhook.test" }, NOUVEAU);
verifier("le test de SasPay : 503", r.statut, 503);
r = await envoyer({ event: "transaction.success", data: { id: "pay_x" } }, BON);
verifier("un paiement : 503", r.statut, 503);

console.log(echecs ? `\n${echecs} échec(s).` : "\nTout est bon.");
process.exit(echecs ? 1 : 0);
