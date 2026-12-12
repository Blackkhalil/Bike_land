import { NextResponse, type NextRequest } from "next/server";

import { jetonValide, modeAcces, NOM_COOKIE } from "@/lib/admin";

/**
 * Sépare le site public et l'administration, selon le rôle du déploiement
 * (`BIKELAND_ROLE`, voir src/lib/deploiement.ts).
 *
 *  - Sur le site public, /admin et /api/admin n'existent pas : « page
 *    introuvable », comme pour n'importe quelle adresse inventée. Rien
 *    n'indique qu'une administration existe.
 *  - Sur l'administration, la racine mène à /admin, et toute page
 *    publique renvoie vers le site public. Les tâches planifiées et le
 *    webhook de paiement n'y tournent pas : c'est le site qui les tient.
 *
 * Sans rôle défini, rien n'est filtré par rôle : le déploiement sert tout,
 * comme avant la séparation. Dans tous les cas, une page d'administration
 * exige une session valide (voir plus bas).
 *
 * En production, une page demandée sur une ancienne adresse renvoie d'abord
 * vers la même page à l'adresse officielle (voir `adresseOfficielle`).
 *
 * Le chemin est comparé décodé et en minuscules : « /%61dmin » ou
 * « /ADMIN » ne doivent pas passer là où « /admin » est refusé. Et le
 * proxy voit toutes les adresses, fichiers compris, pour qu'une route
 * dynamique d'admin appelée avec une extension (« /api/admin/velos/x.png »)
 * ne lui échappe pas. Les pages d'admin refusent en plus d'elles-mêmes le
 * rôle « site » (src/lib/admin.ts).
 */
function cheminNormalise(pathname: string): string {
  let chemin = pathname;
  try {
    chemin = decodeURIComponent(pathname);
  } catch {
    // Encodage invalide : on garde le chemin tel quel, il sera refusé plus loin.
  }
  // Un préchargement de segment (« /admin.segments/_tree.segment ») vise la
  // page qui le précède, comme Next le comprend lui-même : sans cela, il
  // échappait aux deux contrôles ci-dessous.
  return chemin.toLowerCase().replace(/\/{2,}/g, "/").replace(/\.segments\/.*$/, "");
}

/**
 * Les fichiers, reconnus à leur extension. Une liste fermée, et non « tout
 * ce qui porte un point » : un lien de suivi (« BL-XXXX.partie.signature »)
 * est une page, et doit renvoyer comme les autres.
 */
const FICHIER =
  /\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|mp4|webm|mov|m4v|mp3|ogg|wav|woff2?|ttf|otf|eot|css|js|mjs|map|txt|xml|json|webmanifest|pdf|csv|zip)$/;

/**
 * L'adresse officielle où renvoyer la requête, ou null pour la servir ici.
 *
 * Depuis le 12 décembre 2026, le site vit sur bikelandbj.com et
 * l'administration sur admin.bikelandbj.com. Les anciennes adresses
 * (bike-land.vercel.app, bikeland-gestion-rsfaj.vercel.app, celles de chaque
 * déploiement) restent en service, mais leurs pages renvoient de façon
 * permanente vers la même page à l'adresse officielle : 301, ce que Google
 * attend pour un changement d'adresse. Les liens déjà envoyés par email
 * gardent ainsi leur chemin et continuent de marcher.
 *
 * Seules les pages demandées par un navigateur ou un robot renvoient.
 * Restent servis sur place, sans renvoi :
 *  - tout /api/ : SasPay envoie ses notifications de paiement à
 *    https://bike-land.vercel.app/api/paiement/webhook, et Vercel lance la
 *    tâche des rappels sur l'adresse du déploiement. Une notification
 *    renvoyée serait perdue, et la réservation payée jamais confirmée ;
 *  - les fichiers (images, vidéos, polices, robots.txt, plan du site) :
 *    l'optimiseur d'images de Vercel ou une messagerie peuvent venir les
 *    chercher à une ancienne adresse sans suivre de renvoi ;
 *  - tout ce qui n'est pas GET ou HEAD : un envoi renvoyé en 301 perdrait
 *    son corps ;
 *  - les préchargements de segments (« .segments/ ») ;
 *  - les aperçus et la machine locale : seule la production renvoie ;
 *  - un déploiement sans adresse officielle réglée (NEXT_PUBLIC_SITE_URL
 *    pour le site, ADMIN_URL pour l'administration), mal saisie, ou sans rôle.
 *
 * Les autres requêtes du routeur de Next renvoient comme les pages : Next
 * retire l'en-tête RSC et le paramètre _rsc avant d'appeler le proxy (doc
 * proxy.md, « RSC requests and rewrites »), on ne peut donc pas les
 * reconnaître ici. Un onglet ouvert avant la mise en ligne se recharge alors
 * en entier sur la nouvelle adresse au clic suivant, ce qu'il ferait de
 * toute façon après un déploiement.
 */
function adresseOfficielle(requete: NextRequest, role: string | undefined, chemin: string): URL | null {
  if (process.env.VERCEL_ENV !== "production") return null;
  if (requete.method !== "GET" && requete.method !== "HEAD") return null;
  if (chemin === "/api" || chemin.startsWith("/api/")) return null;
  const brut = requete.nextUrl.pathname.toLowerCase();
  if (FICHIER.test(brut) || FICHIER.test(chemin) || brut.includes(".segments/")) return null;
  const reglee =
    role === "site" ? process.env.NEXT_PUBLIC_SITE_URL : role === "admin" ? process.env.ADMIN_URL : undefined;
  if (!reglee?.trim()) return null;
  let officielle: URL;
  try {
    officielle = new URL(reglee.trim());
  } catch {
    return null;
  }
  // Une faute de saisie dans Vercel (« admin.bikelandbj.com:443 »,
  // « htps://… ») se lit comme une adresse sans hôte ni origine : elle ferait
  // planter le proxy, et toutes les pages répondraient 500. Mieux vaut ne
  // rien renvoyer.
  if (officielle.protocol !== "https:" && officielle.protocol !== "http:") return null;
  const hote = (requete.headers.get("x-forwarded-host") ?? requete.headers.get("host") ?? requete.nextUrl.host)
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!hote || hote === officielle.host.toLowerCase()) return null;
  // Comme plus bas : le chemin est posé sur l'adresse officielle, jamais
  // résolu contre elle, pour que le renvoi ne mène jamais ailleurs.
  const cible = new URL(officielle.origin);
  cible.pathname = requete.nextUrl.pathname;
  cible.search = requete.nextUrl.search;
  return cible;
}

export function proxy(requete: NextRequest) {
  const role = process.env.BIKELAND_ROLE?.trim().toLowerCase();
  const { pathname } = requete.nextUrl;
  const chemin = cheminNormalise(pathname);

  const officielle = adresseOfficielle(requete, role, chemin);
  if (officielle) return NextResponse.redirect(officielle, 301);
  const cheminAdmin =
    chemin === "/admin" || chemin.startsWith("/admin/") || chemin === "/api/admin" || chemin.startsWith("/api/admin/");

  if (role === "site" && cheminAdmin) {
    return NextResponse.rewrite(new URL("/page-introuvable", requete.url), { status: 404 });
  }

  if (role === "admin" && !cheminAdmin) {
    // Les fichiers du site (images, polices, robots.txt…) restent servis :
    // les pages d'admin en ont besoin.
    if (/\.[a-z0-9]+$/.test(chemin) && !chemin.startsWith("/api/")) return NextResponse.next();
    if (chemin === "/") return NextResponse.redirect(new URL("/admin", requete.url));
    if (chemin.startsWith("/api/")) {
      return NextResponse.json({ erreur: "Introuvable." }, { status: 404 });
    }
    // Le chemin est posé sur l'adresse du site, jamais résolu contre elle :
    // `new URL("//autre-site.com/x", site)` mènerait à autre-site.com, et
    // l'administration deviendrait une redirection ouverte.
    const cible = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://bike-land.vercel.app");
    cible.pathname = pathname;
    cible.search = requete.nextUrl.search;
    return NextResponse.redirect(cible);
  }

  // Les pages d'administration ne se rendent qu'avec une session valide, y
  // compris les requêtes du routeur (RSC) : Next peut rendre une page sans
  // son gabarit, et la vérification du gabarit ne suffit donc pas. Le
  // proxy voit toutes les requêtes ; les pages revérifient de leur côté,
  // et les routes /api/admin vérifient chacune la session.
  const pageAdmin = (chemin === "/admin" || chemin.startsWith("/admin/")) && chemin !== "/admin/connexion";
  if (pageAdmin && role !== "site") {
    const mode = modeAcces();
    const autorise =
      mode === "ouvert" || (mode === "protege" && jetonValide(requete.cookies.get(NOM_COOKIE)?.value));
    if (!autorise) {
      const reponse = NextResponse.redirect(new URL("/admin/connexion", requete.url));
      reponse.headers.set("X-Robots-Tag", "noindex, nofollow");
      return reponse;
    }
  }

  const reponse = NextResponse.next();
  // L'administration ne doit jamais apparaître dans un moteur de recherche.
  if (cheminAdmin || role === "admin") reponse.headers.set("X-Robots-Tag", "noindex, nofollow");
  return reponse;
}

export const config = {
  // Tout, sauf les fichiers que Next sert lui-même et que les deux
  // déploiements servent pareil.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
