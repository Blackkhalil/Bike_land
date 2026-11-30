/**
 * Identification de l'appelant, pour limiter les essais répétés.
 *
 * Les essais se comptent en base (`depot.compterEssai`), et non plus en
 * mémoire du processus : sur Vercel, chaque nouvelle instance repartait de
 * zéro. Ce fichier ne fournit que la clé de ces compteurs : la connexion à
 * l'espace d'exploitation, le formulaire de contact, les inscriptions
 * Octobre rose et Padel bike, et les offres de groupe.
 */

/**
 * Identifie l'appelant.
 *
 * Derrière un reverse proxy (Vercel, Nginx), l'adresse vue par Node est
 * celle du proxy : on lit donc l'en-tête qu'il pose. Cet en-tête est
 * falsifiable si le site est exposé sans proxy, on ne s'en sert que pour
 * répartir un quota, jamais pour autoriser quoi que ce soit.
 */
export function identifiantAppelant(requete: Request): string {
  const transmise = requete.headers.get("x-forwarded-for");
  if (transmise) return transmise.split(",")[0].trim();
  return requete.headers.get("x-real-ip") ?? "inconnu";
}
