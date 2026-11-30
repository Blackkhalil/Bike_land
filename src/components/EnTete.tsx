"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { BoutonLien } from "./Bouton";
import { Marque } from "./Marque";
import { navigationPrincipale, navigationSecondaire } from "@/lib/site";

/**
 * En-tête collant.
 *
 * Logo à gauche, navigation centrée, actions à droite, la composition
 * des références fournies. Transparent au-dessus du héros, il bascule en
 * noir opaque après 80px de défilement (brief §2).
 *
 * Sur mobile, le logo et le bouton « Réserver » restent visibles en
 * permanence : c'est le CTA principal du site, il ne se cache pas dans
 * un menu. Le reste de la navigation passe dans le panneau plein écran.
 *
 * `locationLibre` : se réserve-t-elle en ligne ? Fermée depuis le tableau
 * de bord, « Réserver » mène aux sorties, et non à un catalogue où plus
 * rien ne se réserve.
 */
export function EnTete({ locationLibre = true }: { locationLibre?: boolean }) {
  const chemin = usePathname();
  const [defile, setDefile] = useState(false);
  // Le menu s'ouvre pour une page donnée : dès que le chemin change (logo,
  // « Réserver », retour en arrière), il se referme de lui-même, sans
  // effet. Son chemin est alors oublié, pendant ce même rendu : sans cela,
  // revenir plus tard sur la page rouvrait le menu tout seul.
  const [cheminDuMenu, setCheminDuMenu] = useState<string | null>(null);
  const menuOuvert = cheminDuMenu === chemin;
  if (cheminDuMenu !== null && !menuOuvert) setCheminDuMenu(null);
  const fermerMenu = () => setCheminDuMenu(null);
  const boutonMenu = useRef<HTMLButtonElement>(null);

  const surAccueil = chemin === "/";
  const opaque = defile || !surAccueil || menuOuvert;

  useEffect(() => {
    const auDefilement = () => setDefile(window.scrollY > 80);
    auDefilement();
    window.addEventListener("scroll", auDefilement, { passive: true });
    return () => window.removeEventListener("scroll", auDefilement);
  }, []);

  // Menu ouvert : la page derrière ne défile plus, et ce que le panneau
  // recouvre devient inerte (le contenu, le pied de page, la bulle du
  // chatbot) : la touche Tab n'y mène plus. Le bandeau de l'exploitant,
  // affiché par-dessus le panneau, reste utilisable. Échap referme le menu
  // et rend le focus au bouton qui l'a ouvert.
  useEffect(() => {
    if (!menuOuvert) return;
    const derriere = document.querySelectorAll<HTMLElement>(
      "#contenu, #contenu ~ footer, #contenu ~ div:not([data-evite-bulle])",
    );
    document.body.style.overflow = "hidden";
    derriere.forEach((element) => (element.inert = true));
    const auClavier = (evenement: KeyboardEvent) => {
      if (evenement.key !== "Escape") return;
      setCheminDuMenu(null);
      boutonMenu.current?.focus();
    };
    document.addEventListener("keydown", auClavier);
    // Une tablette qu'on tourne peut passer à la largeur `lg`, où le panneau
    // et son bouton disparaissent : le menu se referme, sinon la page
    // resterait inerte, sans plus rien pour la débloquer.
    const grandEcran = window.matchMedia("(min-width: 64rem)");
    const auChangementDeLargeur = () => {
      if (grandEcran.matches) setCheminDuMenu(null);
    };
    grandEcran.addEventListener("change", auChangementDeLargeur);
    return () => {
      document.body.style.overflow = "";
      derriere.forEach((element) => (element.inert = false));
      document.removeEventListener("keydown", auClavier);
      grandEcran.removeEventListener("change", auChangementDeLargeur);
    };
  }, [menuOuvert]);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 text-craie transition-colors duration-300 ${
        opaque ? "bg-noir-piste" : "bg-transparent"
      }`}
    >
      {/* Sous 1024 px, la navigation centrale disparaît : en grille, les
          actions tombaient alors dans la colonne du milieu, collées à
          gauche, et le bouton menu sortait de l'écran à 320 px. Elles
          vont donc à droite (flex), avec des marges plus serrées sous
          360 px ; la grille à trois colonnes revient avec la navigation. */}
      <div className="mx-auto flex h-[72px] max-w-[1280px] items-center justify-between gap-2 px-4 min-[360px]:gap-3 min-[360px]:px-5 sm:px-8 lg:grid lg:grid-cols-[auto_1fr_auto] lg:gap-6">
        {/* Sous 300 px (téléphone pliant fermé), le symbole reste seul : avec
            le nom, le bouton du menu sortait de l'écran. */}
        <Link
          href="/"
          aria-label="Bike Land, retour à l'accueil"
          onClick={fermerMenu}
          className="flex min-h-11 shrink-0 items-center"
        >
          <Marque className="max-[299px]:[&>span:last-child]:hidden" />
        </Link>

        <nav aria-label="Navigation principale" className="hidden justify-center gap-9 lg:flex">
          {navigationPrincipale.map((lien) => {
            const actif = chemin?.startsWith(lien.href);
            return (
              <Link
                key={lien.href}
                href={lien.href}
                aria-current={actif ? "page" : undefined}
                className={`inline-flex min-h-11 items-center text-[0.9rem] font-medium transition-colors ${
                  actif ? "text-orange-signal" : "text-craie hover:text-orange-signal"
                }`}
              >
                {lien.libelle}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 min-[360px]:gap-3">
          <Link
            href="/reservation/suivi"
            onClick={fermerMenu}
            className="hidden text-[0.9rem] font-medium text-craie/70 transition-colors hover:text-craie md:inline-flex md:min-h-11 md:items-center"
          >
            Ma réservation
          </Link>

          {/* Au-dessus du héros, l'en-tête est transparent et l'aplat
              orange passe derrière ce bouton : un bouton orange y
              deviendrait invisible. Il passe donc en craie tant que
              l'en-tête n'est pas opaque. */}
          <BoutonLien
            href={locationLibre ? "/velos" : "/produits"}
            variante={opaque ? "primaire" : "clair"}
            taille="sm"
            onClick={fermerMenu}
            className="max-[359px]:px-3"
          >
            Réserver
          </BoutonLien>

          <button
            ref={boutonMenu}
            type="button"
            onClick={() => setCheminDuMenu(menuOuvert ? null : chemin)}
            aria-expanded={menuOuvert}
            aria-controls="menu-mobile"
            className="grid h-11 w-11 place-items-center rounded-[var(--radius-bouton)] border border-craie/25 lg:hidden"
          >
            <span className="sr-only">{menuOuvert ? "Fermer le menu" : "Ouvrir le menu"}</span>
            <span className="relative block h-3.5 w-5">
              <span
                className={`absolute left-0 h-[2px] w-full bg-current transition-all duration-200 ${
                  menuOuvert ? "top-1.5 rotate-45" : "top-0"
                }`}
              />
              <span
                className={`absolute left-0 top-1.5 h-[2px] w-full bg-current transition-opacity duration-150 ${
                  menuOuvert ? "opacity-0" : "opacity-100"
                }`}
              />
              <span
                className={`absolute left-0 h-[2px] w-full bg-current transition-all duration-200 ${
                  menuOuvert ? "top-1.5 -rotate-45" : "top-3"
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {menuOuvert && (
        // Le panneau défile en lui-même : la page derrière est bloquée, et
        // sur un téléphone tenu à l'horizontale ses derniers liens
        // tomberaient sous l'écran, hors d'atteinte. Il couvre tout l'écran
        // sous l'en-tête : à la hauteur de ses seuls liens, il laissait voir
        // la page dessous, immobile mais encore cliquable. Sa marge du bas
        // laisse place au bandeau de l'exploitant, quand il est affiché.
        <div
          id="menu-mobile"
          className="h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain border-t border-craie/15 bg-noir-piste px-4 pb-[calc(2.5rem+var(--hauteur-bandeau,0px))] pt-6 min-[360px]:px-5 sm:px-8 lg:hidden"
        >
          <nav aria-label="Navigation mobile" className="flex flex-col">
            {[...navigationPrincipale, ...navigationSecondaire].map((lien) => (
              <Link
                key={lien.href}
                href={lien.href}
                // Un lien vers la page en cours ne change pas le chemin :
                // le clic referme donc aussi le menu.
                onClick={fermerMenu}
                className="titre-editorial border-b border-craie/12 py-4 text-[1.75rem] text-craie"
              >
                {lien.libelle}
              </Link>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
}
