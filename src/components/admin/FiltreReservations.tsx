"use client";

import { useRouter } from "next/navigation";
import { useTransition, type FormEvent, type ReactNode } from "react";

/**
 * Le filtre de la liste des réservations, et son bouton « Filtrer ».
 *
 * Il passe par le routeur au lieu de recharger la page : rechargée, elle
 * s'affichait parfois après que le navigateur avait renoncé à l'ancre
 * #liste, et restait en haut. La page ne se recharge donc plus, et le
 * navigateur n'affiche aucun chargement : le bouton pâlit le temps que la
 * liste arrive, ce qui évite de cliquer deux fois sur un réseau lent. Sans
 * JavaScript, le formulaire reste un simple GET.
 */
export function FiltreReservations({ children, className }: { children: ReactNode; className?: string }) {
  const routeur = useRouter();
  const [enCours, demarrer] = useTransition();

  const filtrer = (evenement: FormEvent<HTMLFormElement>) => {
    evenement.preventDefault();
    const champs = new URLSearchParams();
    for (const [nom, valeur] of new FormData(evenement.currentTarget)) {
      if (typeof valeur === "string") champs.append(nom, valeur);
    }
    demarrer(() => routeur.push(`/admin/reservations?${champs.toString()}#liste`));
  };

  return (
    <form method="get" action="/admin/reservations#liste" onSubmit={filtrer} className={className}>
      {children}
      <button
        type="submit"
        disabled={enCours}
        className="h-11 rounded-full bg-noir-piste px-5 text-[0.82rem] font-semibold text-craie transition-opacity disabled:opacity-40 pointer-fine:h-9"
      >
        Filtrer
      </button>
    </form>
  );
}
