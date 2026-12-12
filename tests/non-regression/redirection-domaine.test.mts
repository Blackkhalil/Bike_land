// Depuis le 12 décembre 2026, Bike Land vit sur bikelandbj.com (site) et
// admin.bikelandbj.com (administration). Le propriétaire veut que tout
// renvoie vers la nouvelle adresse.
//
// On vérifie :
//  - en production, une page demandée sur une ancienne adresse renvoie en 301
//    vers la même page, requête comprise, à l'adresse officielle ;
//  - le webhook SasPay et toutes les routes /api/ restent servis sur
//    l'ancienne adresse : SasPay y envoie ses notifications de paiement, et
//    une notification renvoyée serait perdue ;
//  - les fichiers (images, vidéos, robots.txt, plan du site), les envois
//    (POST) et les préchargements de segments restent servis ;
//  - une adresse officielle mal saisie dans Vercel ne fait jamais planter le
//    proxy (sinon : erreur 500 sur toutes les pages) ;
//  - rien ne renvoie sur un aperçu, en local, ou sans adresse officielle ;
//  - le renvoi ne peut jamais mener vers un autre site ;
//  - le reste du proxy (404 de l'admin sur le site, pages publiques de
//    l'administration, connexion) ne change pas.
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { NextRequest } from "next/server";

for (const nom of ["DATABASE_URL", "VERCEL_ENV", "BIKELAND_ROLE", "NEXT_PUBLIC_SITE_URL", "ADMIN_URL"]) {
  delete process.env[nom];
}
process.env.ADMIN_PASSWORD = "mot-de-passe-de-test";
process.env.ADMIN_SESSION_SECRET = "secret-de-session-de-test-assez-long-pour-signer";

const projet = fileURLToPath(new URL("../../", import.meta.url));
const { proxy } = await import(pathToFileURL(join(projet, "src/proxy.ts")).href);

let echecs = 0;
const verifier = (nom: string, obtenu: unknown, attendu: unknown) => {
  const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
  if (!ok) echecs += 1;
  console.log(`${ok ? "OK  " : "FAUX"} ${nom}${ok ? "" : ` : ${JSON.stringify(obtenu)} au lieu de ${JSON.stringify(attendu)}`}`);
};

/** Une requête comme Vercel la présente au proxy : l'hôte demandé est dans x-forwarded-host. */
const demander = (url: string, methode = "GET", hoteTransmis?: string, entetes: Record<string, string> = {}) => {
  const adresse = new URL(url);
  return new NextRequest(url, {
    method: methode,
    headers: { "x-forwarded-host": hoteTransmis ?? adresse.host, ...entetes },
    body: methode === "POST" ? "{}" : undefined,
  });
};

/** Ce que fait le proxy : renvoi (statut et destination), réécriture, ou passage. */
const issue = (reponse: Response) => {
  const location = reponse.headers.get("location");
  if (location) return `${reponse.status} ${location}`;
  if (reponse.headers.get("x-middleware-rewrite")) return `réécrit ${reponse.status}`;
  if (reponse.headers.get("x-middleware-next")) return "servi";
  return `autre ${reponse.status}`;
};

const regler = (variables: Record<string, string | undefined>) => {
  for (const [nom, valeur] of Object.entries(variables)) {
    if (valeur === undefined) delete process.env[nom];
    else process.env[nom] = valeur;
  }
};

// ---------- Site public, en production ----------
regler({ VERCEL_ENV: "production", BIKELAND_ROLE: "site", NEXT_PUBLIC_SITE_URL: "https://bikelandbj.com" });

verifier("site : l'accueil de l'ancienne adresse renvoie en 301",
  issue(proxy(demander("https://bike-land.vercel.app/"))), "301 https://bikelandbj.com/");
verifier("site : un lien de suivi déjà envoyé garde son chemin et sa requête",
  issue(proxy(demander("https://bike-land.vercel.app/reservation/BL-ABC123.signature?paye=1"))),
  "301 https://bikelandbj.com/reservation/BL-ABC123.signature?paye=1");
verifier("site : un vrai jeton de suivi (référence.partie.signature) est une page, pas un fichier",
  ["BL-K7Q2ZX.k3J9xQ2mP7vL1nR8tY4wZ6aB.Hq9fT2kLm8Np3Rs7Vx1Yz5Ab4Cd6Ef8Gh0Ij2Kl",
    "BL-K7Q2ZX.k3J9x_2mP7vL1n-8tY4wZ6aB.Hq9fT2k-m8Np3Rs7Vx1Yz5_b4Cd6Ef8Gh0Ij2Kl"]
    .map((jeton) => issue(proxy(demander(`https://bike-land.vercel.app/reservation/${jeton}`)))),
  ["301 https://bikelandbj.com/reservation/BL-K7Q2ZX.k3J9xQ2mP7vL1nR8tY4wZ6aB.Hq9fT2kLm8Np3Rs7Vx1Yz5Ab4Cd6Ef8Gh0Ij2Kl",
    "301 https://bikelandbj.com/reservation/BL-K7Q2ZX.k3J9x_2mP7vL1n-8tY4wZ6aB.Hq9fT2k-m8Np3Rs7Vx1Yz5_b4Cd6Ef8Gh0Ij2Kl"]);
verifier("site : l'adresse d'un déploiement renvoie aussi",
  issue(proxy(demander("https://bike-land-ochi08dhc-khalils-projects-98b9ce03.vercel.app/velos"))),
  "301 https://bikelandbj.com/velos");
verifier("site : une demande HEAD d'une page renvoie aussi",
  issue(proxy(demander("https://bike-land.vercel.app/velos", "HEAD"))), "301 https://bikelandbj.com/velos");
verifier("site : les fichiers restent servis sur l'ancienne adresse (images, vidéos, robots.txt, plan du site)",
  ["/images/velos/rubis.jpg", "/Video/padel/terrain.mp4", "/robots.txt", "/sitemap.xml", "/partage/bike-land-sortie.jpg", "/IMAGES/Logo.PNG"]
    .map((chemin) => issue(proxy(demander(`https://bike-land.vercel.app${chemin}`)))),
  ["servi", "servi", "servi", "servi", "servi", "servi"]);
verifier("site : un envoi (POST) sur une page n'est pas renvoyé",
  issue(proxy(demander("https://bike-land.vercel.app/reservation", "POST"))), "servi");
// Next retire l'en-tête rsc, le paramètre _rsc et le suffixe .rsc avant
// d'appeler le proxy : les autres requêtes du routeur renvoient comme les pages.
verifier("site : les préchargements de segments restent servis",
  [issue(proxy(demander("https://bike-land.vercel.app/velos.segments/_tree.segment"))),
    issue(proxy(demander("https://bike-land.vercel.app/velos.segments/_tree")))],
  ["servi", "servi"]);
verifier("site : le webhook SasPay reste servi sur l'ancienne adresse",
  issue(proxy(demander("https://bike-land.vercel.app/api/paiement/webhook", "POST"))), "servi");
verifier("site : le webhook écrit en majuscules aussi",
  issue(proxy(demander("https://bike-land.vercel.app/API/Paiement/Webhook", "POST"))), "servi");
verifier("site : la tâche des rappels reste servie",
  issue(proxy(demander("https://bike-land.vercel.app/api/cron/rappels"))), "servi");
verifier("site : les autres routes /api/ restent servies",
  [issue(proxy(demander("https://bike-land.vercel.app/api/disponibilite?jour=2026-12-20"))),
    issue(proxy(demander("https://bike-land.vercel.app/api/revalider", "POST"))),
    issue(proxy(demander("https://bike-land.vercel.app/api")))],
  ["servi", "servi", "servi"]);
verifier("site : la nouvelle adresse sert ses pages",
  issue(proxy(demander("https://bikelandbj.com/velos"))), "servi");
verifier("site : la nouvelle adresse est reconnue quelle que soit la casse",
  issue(proxy(demander("https://bikelandbj.com/velos", "GET", "BikeLandBJ.com"))), "servi");
verifier("site : l'hôte transmis par Vercel décide, pas l'adresse interne",
  issue(proxy(demander("https://interne.vercel.internal/velos", "GET", "bikelandbj.com"))), "servi");
verifier("site : un chemin piégé reste sur bikelandbj.com",
  new URL(proxy(demander("https://bike-land.vercel.app//autre-site.com/x")).headers.get("location") ?? "x:").host,
  "bikelandbj.com");
verifier("site : /admin de l'ancienne adresse renvoie, puis reste introuvable sur la nouvelle",
  [issue(proxy(demander("https://bike-land.vercel.app/admin"))), issue(proxy(demander("https://bikelandbj.com/admin")))],
  ["301 https://bikelandbj.com/admin", "réécrit 404"]);

regler({ NEXT_PUBLIC_SITE_URL: "https://bikelandbj.com/" });
verifier("site : une adresse réglée avec un / final ne double pas le /",
  [issue(proxy(demander("https://bike-land.vercel.app/velos"))), issue(proxy(demander("https://bikelandbj.com/velos")))],
  ["301 https://bikelandbj.com/velos", "servi"]);
regler({ NEXT_PUBLIC_SITE_URL: "pas une adresse" });
verifier("site : une adresse réglée illisible ne renvoie pas et ne plante pas",
  issue(proxy(demander("https://bike-land.vercel.app/velos"))), "servi");
regler({ NEXT_PUBLIC_SITE_URL: undefined });
verifier("site : sans adresse réglée, rien ne renvoie",
  issue(proxy(demander("https://bike-land.vercel.app/velos"))), "servi");

regler({ NEXT_PUBLIC_SITE_URL: "https://bikelandbj.com", VERCEL_ENV: "preview" });
verifier("site : un aperçu ne renvoie pas",
  issue(proxy(demander("https://bike-land-git-essai-khalils-projects-98b9ce03.vercel.app/velos"))), "servi");
regler({ VERCEL_ENV: undefined });
verifier("site : en local, rien ne renvoie",
  issue(proxy(demander("http://localhost:3000/velos"))), "servi");

// ---------- Administration, en production ----------
regler({
  VERCEL_ENV: "production",
  BIKELAND_ROLE: "admin",
  NEXT_PUBLIC_SITE_URL: "https://bikelandbj.com",
  ADMIN_URL: "https://admin.bikelandbj.com",
});
verifier("admin : la connexion de l'ancienne adresse renvoie en 301",
  issue(proxy(demander("https://bikeland-gestion-rsfaj.vercel.app/admin/connexion"))),
  "301 https://admin.bikelandbj.com/admin/connexion");
verifier("admin : une page d'un email d'équipe garde son chemin",
  issue(proxy(demander("https://bikeland-gestion-rsfaj.vercel.app/admin/reservations/BL-ABC123?onglet=paiement"))),
  "301 https://admin.bikelandbj.com/admin/reservations/BL-ABC123?onglet=paiement");
verifier("admin : les routes /api/admin de l'ancienne adresse restent servies",
  issue(proxy(demander("https://bikeland-gestion-rsfaj.vercel.app/api/admin/connexion", "POST"))), "servi");
verifier("admin : la nouvelle adresse sert la connexion",
  issue(proxy(demander("https://admin.bikelandbj.com/admin/connexion"))), "servi");
verifier("admin : sans session, une page d'admin mène toujours à la connexion",
  issue(proxy(demander("https://admin.bikelandbj.com/admin/reservations"))),
  "307 https://admin.bikelandbj.com/admin/connexion");
verifier("admin : une page publique mène toujours au site",
  issue(proxy(demander("https://admin.bikelandbj.com/location"))), "307 https://bikelandbj.com/location");
verifier("admin : la racine mène toujours à /admin",
  issue(proxy(demander("https://admin.bikelandbj.com/"))), "307 https://admin.bikelandbj.com/admin");
regler({ ADMIN_URL: undefined });
verifier("admin : sans ADMIN_URL, l'ancienne adresse reste servie",
  issue(proxy(demander("https://bikeland-gestion-rsfaj.vercel.app/admin/connexion"))), "servi");

// Une faute de saisie dans Vercel ne doit jamais faire planter le proxy :
// sans garde, ces valeurs donnaient « TypeError: Invalid URL », donc une
// erreur 500 sur toutes les pages, page de connexion comprise.
const sansPlanter = (url: string) => {
  try {
    return issue(proxy(demander(url)));
  } catch (erreur) {
    return `plante : ${(erreur as Error).message}`;
  }
};
for (const fautive of ["admin.bikelandbj.com:443", "htps://admin.bikelandbj.com", "Admin: https://admin.bikelandbj.com", "localhost:3000"]) {
  regler({ ADMIN_URL: fautive });
  verifier(`admin : ADMIN_URL mal saisie (« ${fautive} ») ne fait rien planter`,
    [sansPlanter("https://bikeland-gestion-rsfaj.vercel.app/admin/connexion"), sansPlanter("https://admin.bikelandbj.com/admin/connexion")],
    ["servi", "servi"]);
}
regler({ BIKELAND_ROLE: "site", ADMIN_URL: "https://admin.bikelandbj.com", NEXT_PUBLIC_SITE_URL: "bikelandbj.com:" });
verifier("site : NEXT_PUBLIC_SITE_URL mal saisie ne fait rien planter",
  sansPlanter("https://bike-land.vercel.app/velos"), "servi");
regler({ BIKELAND_ROLE: "admin", NEXT_PUBLIC_SITE_URL: "https://bikelandbj.com" });

// ---------- Sans rôle ----------
regler({ BIKELAND_ROLE: undefined, ADMIN_URL: "https://admin.bikelandbj.com" });
verifier("sans rôle : rien ne renvoie",
  issue(proxy(demander("https://bike-land.vercel.app/velos"))), "servi");

if (echecs) {
  console.log(`\n${echecs} vérification(s) en échec`);
  process.exitCode = 1;
}
