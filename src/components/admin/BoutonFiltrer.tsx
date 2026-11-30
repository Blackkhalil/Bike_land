"use client";

import { useFormStatus } from "react-dom";

/**
 * Le bouton « Filtrer » d'un formulaire `next/form`. Le filtre ne recharge
 * plus la page, et le navigateur n'affiche donc aucun chargement : le
 * bouton pâlit le temps que la liste arrive.
 */
export function BoutonFiltrer() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="h-11 rounded-full bg-noir-piste px-5 text-[0.82rem] font-semibold text-craie transition-opacity disabled:opacity-40 pointer-fine:h-9"
    >
      Filtrer
    </button>
  );
}
