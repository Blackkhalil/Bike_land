import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variante = "primaire" | "sombre" | "clair" | "contour";
type Taille = "sm" | "md" | "lg";

/**
 * L'orange est un signal : il ne marque que ce sur quoi on peut cliquer
 * pour avancer. `primaire` est donc l'unique bouton plein orange, et il
 * ne doit y en avoir qu'un par écran, le second choix prend `contour`.
 */
const variantes: Record<Variante, string> = {
  primaire: "bg-orange-signal text-noir-piste hover:bg-orange-vif",
  sombre: "bg-noir-piste text-craie hover:bg-noir-releve",
  clair: "bg-craie text-noir-piste hover:bg-white",
  contour: "border border-current text-current hover:bg-current/10",
};

// Cibles tactiles : 44px minimum au doigt (brief §4), ce que garantit
// `py-3` en taille md et au-delà, et `min-h-11` en taille sm. Sous 360 px,
// la taille lg resserre ses marges pour garder son libellé sur une ligne.
const tailles: Record<Taille, string> = {
  sm: "min-h-11 px-4 py-2.5 text-[0.8rem]",
  md: "px-6 py-3 text-sm",
  lg: "px-8 py-4 text-[0.95rem] max-[359px]:px-4",
};

// Angles droits partout dans le site ; le bouton est la seule exception
// autorisée, à 2px (brief §2). Un libellé sur deux lignes reste centré et
// équilibré : un lien aligne son texte à gauche, là où un bouton le centre.
const base =
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-bouton)] text-center text-balance font-semibold " +
  "uppercase tracking-[0.06em] transition-colors duration-200 " +
  "disabled:pointer-events-none disabled:opacity-45";

/**
 * Les classes d'un bouton, pour un élément qui n'est ni `Bouton` ni
 * `BoutonLien` mais doit leur ressembler (le lien qui ouvre le chatbot des
 * offres de groupe).
 */
export function classesBouton(variante: Variante = "primaire", taille: Taille = "md", className = ""): string {
  return `${base} ${variantes[variante]} ${tailles[taille]} ${className}`;
}

export function Bouton({
  variante = "primaire",
  taille = "md",
  className = "",
  children,
  ...props
}: ComponentProps<"button"> & { variante?: Variante; taille?: Taille }) {
  return (
    <button className={`${base} ${variantes[variante]} ${tailles[taille]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function BoutonLien({
  href,
  variante = "primaire",
  taille = "md",
  className = "",
  children,
  ...props
}: ComponentProps<typeof Link> & { variante?: Variante; taille?: Taille; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={`${base} ${variantes[variante]} ${tailles[taille]} ${className}`}
      {...props}
    >
      {children}
    </Link>
  );
}
