"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Marque } from "@/components/Marque";
import { site } from "@/lib/site";

/**
 * Barre latérale de l'espace exploitant.
 *
 * Elle affiche en permanence la source de données active : en mode
 * démonstration, les écritures ne sont pas persistées, et l'exploitant
 * doit le savoir avant de saisir quoi que ce soit.
 *
 * Sous 1024 px, une barre collante en haut de l'écran ouvre le même menu
 * par-dessus la page, là où l'on se trouve. Le menu est ouvert pour un
 * chemin : il se referme dès que la page change (logo, retour, lien), sans
 * effet, et ce chemin est alors oublié. Il se referme aussi avec Échap, où
 * que soit le focus, et quand le focus passe dans la page qu'il recouvre.
 */

const liens = [
  { href: "/admin/aujourdhui", libelle: "La sortie du jour" },
  { href: "/admin/especes", libelle: "Ventes en espèces" },
  { href: "/admin", libelle: "Tableau de bord", exact: true },
  { href: "/admin/bilan", libelle: "Bilan des semaines" },
  { href: "/admin/reservations", libelle: "Réservations" },
  { href: "/admin/remboursements", libelle: "Remboursements" },
  { href: "/admin/preuves", libelle: "Preuves de réduction" },
  { href: "/admin/velos", libelle: "Parc de vélos" },
  { href: "/admin/reglages", libelle: "Réglages des produits" },
  { href: "/admin/clients", libelle: "Clients" },
  { href: "/admin/avis", libelle: "Avis clients" },
  { href: "/admin/messages", libelle: "Messages reçus" },
  { href: "/admin/parrainage", libelle: "Parrainage" },
  { href: "/admin/journal", libelle: "Journal" },
];

/**
 * Le nombre de captures à vérifier, relu après chaque navigation (le layout
 * qui le donne ne se re-rend pas quand on navigue dans l'administration) et
 * après chaque nouveau rendu du layout (une décision, puis router.refresh()),
 * même quand le nombre qu'il a compté n'a pas changé : `rendu` change à
 * chaque rendu du layout. Une lecture qui échoue garde le dernier nombre
 * connu.
 */
function usePreuvesAVerifier(chemin: string, duLayout: number, rendu: string): number {
  const [lu, setLu] = useState<{ pour: string; valeur: number } | null>(null);
  useEffect(() => {
    const controleur = new AbortController();
    fetch("/api/admin/preuves", { cache: "no-store", signal: controleur.signal })
      .then((reponse) => (reponse.ok ? reponse.json() : null))
      .then((corps: { enAttente?: unknown } | null) => {
        if (typeof corps?.enAttente === "number") setLu({ pour: rendu, valeur: corps.enAttente });
      })
      .catch(() => undefined);
    return () => controleur.abort();
  }, [chemin, rendu]);
  // Le layout vient de se re-rendre : son nombre vaut jusqu'à la lecture qui suit.
  return lu && lu.pour === rendu ? lu.valeur : duLayout;
}

export function NavigationAdmin({
  protege,
  modeDonnees,
  preuvesAVerifier = 0,
  rendu = "",
}: {
  protege: boolean;
  modeDonnees: "postgres" | "demo";
  /** Les captures de réduction qui attendent, au rendu du layout : leur nombre à côté de « Preuves de réduction » (décision 24). */
  preuvesAVerifier?: number;
  /** Une marque propre à chaque rendu du layout : le nombre se relit à chaque nouveau rendu, même inchangé. */
  rendu?: string;
}) {
  const chemin = usePathname();
  const routeur = useRouter();
  const [ouvertSur, setOuvertSur] = useState<string | null>(null);
  const ouvert = ouvertSur === chemin;
  // La page a changé (retour, lien de la page) : le chemin du menu est
  // oublié, pendant ce même rendu. Sans cela, revenir plus tard sur la page
  // rouvrait le menu tout seul.
  if (ouvertSur !== null && !ouvert) setOuvertSur(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const boutonMenu = useRef<HTMLButtonElement>(null);
  const enAttenteDeVerification = usePreuvesAVerifier(chemin, preuvesAVerifier, rendu);

  const fermer = () => setOuvertSur(null);

  // Menu ouvert : Échap le referme où que soit le focus, et le rend au
  // bouton. Quand le focus passe dans la page (Tab après le dernier lien,
  // champ touché), le menu la cacherait : il se referme aussi. Écouté sur
  // le document, car Safari ne donne pas le focus à un bouton touché.
  useEffect(() => {
    if (!ouvert) return;
    const auClavier = (evenement: KeyboardEvent) => {
      if (evenement.key !== "Escape") return;
      setOuvertSur(null);
      boutonMenu.current?.focus();
    };
    const auFocus = (evenement: FocusEvent) => {
      if (evenement.target instanceof Element && !conteneur.current?.contains(evenement.target)) setOuvertSur(null);
    };
    document.addEventListener("keydown", auClavier);
    document.addEventListener("focusin", auFocus);
    return () => {
      document.removeEventListener("keydown", auClavier);
      document.removeEventListener("focusin", auFocus);
    };
  }, [ouvert]);

  const deconnecter = async () => {
    await fetch("/api/admin/connexion", { method: "DELETE" });
    routeur.push("/admin/connexion");
    routeur.refresh();
  };

  return (
    <div ref={conteneur} className="sticky top-0 z-40 lg:static">
      {/* Barre mobile (69 px de haut, bordure comprise) */}
      <div className="flex items-center justify-between border-b border-craie/15 bg-noir-piste px-5 py-3 text-craie lg:hidden">
        <Link href="/admin" onClick={fermer} className="cible-elargie">
          <Marque taille={26} />
        </Link>
        <button
          ref={boutonMenu}
          type="button"
          onClick={() => setOuvertSur(ouvert ? null : chemin)}
          className="min-h-11 rounded-full border border-craie/30 px-5 py-2 text-[0.85rem] font-semibold"
          aria-expanded={ouvert}
          aria-controls="navigation-admin"
        >
          {ouvert ? "Fermer" : "Menu"}
        </button>
      </div>

      <nav
        id="navigation-admin"
        aria-label="Navigation de l'administration"
        className={`${
          ouvert ? "block" : "hidden"
        } absolute inset-x-0 top-full max-h-[calc(100dvh-69px)] overflow-y-auto overscroll-contain border-b border-craie/15 bg-noir-piste px-5 py-5 text-craie [scrollbar-color:var(--color-gris-cadre)_transparent] lg:fixed lg:inset-y-0 lg:left-0 lg:right-auto lg:flex lg:max-h-none lg:w-64 lg:flex-col lg:border-b-0 lg:border-r lg:border-craie/15 lg:px-6 lg:py-4`}
      >
        <Link href="/admin" className="hidden lg:block">
          <Marque taille={28} />
        </Link>

        <p className="mt-5 hidden text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-craie/40 lg:block">Exploitation</p>
        {/* Sur grand écran, quand la fenêtre est trop basse pour tout
            montrer, seule la liste défile : le bas de la barre (mode de
            données, site public, sécurité, déconnexion) reste visible. Sa
            barre de défilement, fine et grise, montre qu'elle continue :
            celle de Windows, blanche, jurait sur le noir. Les 4 px de marge
            intérieure gardent le contour de focus entier. */}
        <ul className="mt-3 space-y-1 sm:grid sm:grid-cols-2 sm:gap-x-4 sm:gap-y-1 sm:space-y-0 lg:-mx-1 lg:mt-2 lg:block lg:min-h-0 lg:space-y-0.5 lg:overflow-y-auto lg:p-1 lg:[scrollbar-width:thin]">
          {liens.map((lien) => {
            const actif = lien.exact ? chemin === lien.href : chemin.startsWith(lien.href);
            const enAttente = lien.href === "/admin/preuves" ? enAttenteDeVerification : 0;
            return (
              <li key={lien.href}>
                <Link
                  href={lien.href}
                  onClick={fermer}
                  aria-current={actif ? "page" : undefined}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-[var(--radius-bouton)] px-3.5 py-2.5 text-[0.9rem] font-medium transition-colors pointer-fine:min-h-0 lg:py-1.5 ${
                    actif ? "bg-orange-signal text-noir-piste" : "text-craie/75 hover:bg-craie/10 hover:text-craie"
                  }`}
                >
                  {lien.libelle}
                  {enAttente > 0 && (
                    <span
                      className={`grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-[0.75rem] font-bold tabular-nums ${
                        actif ? "bg-noir-piste text-craie" : "bg-orange-signal text-noir-piste"
                      }`}
                    >
                      {enAttente}
                      <span className="sr-only"> à vérifier</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>

        {/* Resserré sur grand écran (note de mode sur une ligne, détail au
            survol, liens du bas serrés) : à la souris, la barre fixe fait
            moins de 800 px de haut, même avec la pastille des preuves. Dans
            une fenêtre plus basse (portable, tablette au doigt), ce bloc
            reste en place et la liste défile. */}
        <div className="mt-8 space-y-3 border-t border-craie/15 pt-5 lg:mt-4 lg:shrink-0 lg:space-y-2 lg:pt-4">
          <p
            title={
              modeDonnees === "demo"
                ? "Les données sont fictives et les modifications ne sont pas conservées. Renseignez DATABASE_URL pour passer sur PostgreSQL."
                : "Les données affichées sont celles de l'exploitation."
            }
            className={`rounded-[var(--radius-bouton)] px-3.5 py-2.5 text-[0.76rem] leading-relaxed lg:py-1.5 ${
              modeDonnees === "demo"
                ? "bg-orange-signal/15 text-orange-signal"
                : "bg-vert-lagune/20 text-vert-lagune-vif"
            }`}
          >
            {modeDonnees === "demo" ? (
              <>
                <strong>Mode démonstration.</strong>
                <span className="lg:hidden">
                  {" "}
                  Les données sont fictives et les modifications ne sont pas conservées.
                  Renseignez <code>DATABASE_URL</code> pour passer sur PostgreSQL.
                </span>
              </>
            ) : (
              <>
                <strong>Base PostgreSQL.</strong>
                <span className="lg:hidden"> Les données affichées sont celles de l&apos;exploitation.</span>
              </>
            )}
          </p>

          <div className="space-y-1 lg:flex lg:flex-wrap lg:gap-x-3 lg:space-y-0">
            {/* Lien complet et non relatif : l'administration peut avoir
                sa propre adresse, où « / » ne mènerait pas au site. */}
            <a
              href={site.url}
              className="flex min-h-11 items-center rounded-[var(--radius-bouton)] px-3.5 py-2 text-[0.85rem] text-craie/60 transition-colors hover:text-craie pointer-fine:min-h-0 lg:py-1"
            >
              ← Voir le site public
            </a>
            <Link
              href="/admin/securite"
              onClick={fermer}
              className="flex min-h-11 items-center rounded-[var(--radius-bouton)] px-3.5 py-2 text-[0.85rem] text-craie/60 transition-colors hover:text-craie pointer-fine:min-h-0 lg:py-1"
            >
              Sécurité du compte
            </Link>

            {protege && (
              <button
                type="button"
                onClick={deconnecter}
                className="flex min-h-11 w-full items-center rounded-[var(--radius-bouton)] px-3.5 py-2 text-left text-[0.85rem] text-craie/60 transition-colors hover:text-craie pointer-fine:min-h-0 lg:w-auto lg:py-1"
              >
                Se déconnecter
              </button>
            )}
          </div>
        </div>
      </nav>
    </div>
  );
}
