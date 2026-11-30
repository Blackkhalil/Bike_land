"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  GAMMES,
  PRIX_GBASHI_BIKE_XOF,
  PRIX_ROAD_TRIP_XOF,
  prixEntreeLocation,
  type GammeVelo,
} from "@/data/offres";
import { formatXof } from "@/lib/format";
import type { StatutVelo, Velo } from "@/lib/types";

/** La grille de la location libre réglée dans Réglages des produits. */
type Grille = Record<GammeVelo, readonly { heures: number; prixXof: number }[]>;

/** « road trip 3 125 FCFA le samedi », ou « pas de road trip le samedi » : le Classique ne le roule pas. */
function texteRoadTripSamedi(gamme: GammeVelo): string {
  const prix = PRIX_ROAD_TRIP_XOF[gamme];
  return prix === undefined ? "pas de road trip le samedi" : `road trip ${formatXof(prix)} le samedi`;
}

/**
 * Contrôles d'exploitation d'un vélo : sa disponibilité et sa gamme.
 *
 * Ce sont les deux seules choses qui bougent une fois la machine au
 * parc. Le reste de la fiche (géométrie, équipement, photo) relève du
 * catalogue et ne se retouche pas entre deux sorties.
 *
 * La gamme commande le tarif. La changer ici change ce que paieront les
 * prochains clients, rien de plus : les réservations déjà prises gardent
 * le montant inscrit dessus, qui a été payé. C'est pourquoi chaque bouton
 * affiche son prix, et qu'une confirmation le redit avant d'agir.
 *
 * Le changement est immédiat et se répercute sur le site public : un
 * vélo passé à l'atelier disparaît des dates réservables dans la minute.
 * L'effet de chaque statut est écrit sous son bouton (une infobulle
 * n'existe pas au doigt), et le retrait du parc demande confirmation.
 */

const OPTIONS: { valeur: StatutVelo; libelle: string; consequence: string }[] = [
  {
    valeur: "DISPONIBLE",
    libelle: "En service",
    consequence: "Réservable sur le site.",
  },
  {
    valeur: "MAINTENANCE",
    libelle: "À l'atelier",
    consequence: "Visible sur le site mais non réservable.",
  },
  {
    valeur: "RETIRE",
    libelle: "Retiré du parc",
    consequence: "N'apparaît plus du tout sur le site.",
  },
];

export function ControlesVelo({
  velo,
  grille,
}: {
  velo: Velo;
  /** La grille réglée : le prix d'une heure de chaque gamme en vient. */
  grille: Grille;
}) {
  const routeur = useRouter();
  const [enCours, demarrerTransition] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  const envoyer = async (champs: { statut?: StatutVelo; gamme?: GammeVelo }) => {
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/velos/${velo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(champs),
      });
      if (!reponse.ok) {
        const donnees = await reponse.json().catch(() => ({}));
        setErreur(donnees.erreur ?? "La modification a échoué.");
        return false;
      }
      demarrerTransition(() => routeur.refresh());
      return true;
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
      return false;
    }
  };

  return (
    <div className={`mt-4 border-t border-noir-piste/10 pt-4 ${enCours ? "opacity-60" : ""}`}>
      {/* ------------------------------------------------ Disponibilité */}
      <p className="etiquette opacity-70">Disponibilité</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {OPTIONS.map((option) => {
          const actif = velo.statut === option.valeur;
          return (
            <button
              key={option.valeur}
              type="button"
              onClick={() => {
                if (actif) return;
                if (
                  option.valeur === "RETIRE" &&
                  !window.confirm(
                    `Retirer ${velo.nom} du parc\u00a0? Il n'apparaîtra plus du tout sur le site. Son historique reste consultable, et vous pourrez le remettre en service.`,
                  )
                )
                  return;
                void envoyer({ statut: option.valeur });
              }}
              aria-pressed={actif}
              className={`flex min-h-11 flex-col items-start justify-center rounded-[var(--radius-bouton)] border px-3.5 py-1.5 text-left text-[0.82rem] font-semibold transition-colors ${
                actif
                  ? "border-orange-signal bg-orange-signal text-noir-piste"
                  : "border-noir-piste/20 text-gris-cadre hover:border-noir-piste/50 hover:text-noir-piste"
              }`}
            >
              {option.libelle}
              <span className="text-[0.75rem] font-normal">{option.consequence}</span>
            </button>
          );
        })}
      </div>

      {!OPTIONS.some((option) => option.valeur === velo.statut) && (
        <p className="mt-2 text-[0.78rem] text-gris-cadre">Statut déduit des réservations en cours.</p>
      )}

      {/* -------------------------------------------------------- Gamme */}
      <p className="etiquette mt-5 opacity-70">Gamme et tarif</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {GAMMES.map((gamme) => {
          const actif = velo.gamme === gamme.code;
          const prixHeure = prixEntreeLocation(gamme.code, grille);
          const tarif = `${formatXof(prixHeure)} l'heure, ${texteRoadTripSamedi(gamme.code)}, Gbashi bike ${formatXof(
            PRIX_GBASHI_BIKE_XOF[gamme.code],
          )} par personne, sur commande`;
          return (
            <button
              key={gamme.code}
              type="button"
              onClick={() => {
                if (actif) return;
                if (
                  !window.confirm(
                    `Passer ${velo.nom} en ${gamme.nom}\u00a0? Prix public\u00a0: ${tarif}. Les réservations déjà prises gardent leur montant.`,
                  )
                )
                  return;
                void envoyer({ gamme: gamme.code });
              }}
              aria-pressed={actif}
              title={tarif}
              className={`flex min-h-11 flex-col items-start justify-center rounded-[var(--radius-bouton)] border px-3.5 py-1.5 text-left text-[0.82rem] font-semibold transition-colors ${
                actif
                  ? "border-orange-signal bg-orange-signal text-noir-piste"
                  : "border-noir-piste/20 text-gris-cadre hover:border-noir-piste/50 hover:text-noir-piste"
              }`}
            >
              {gamme.nom}
              <span className="text-[0.75rem] font-normal tabular-nums">{formatXof(prixHeure)} l&apos;heure</span>
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-[0.78rem] text-gris-cadre">
        {formatXof(prixEntreeLocation(velo.gamme, grille))} l&apos;heure, {texteRoadTripSamedi(velo.gamme)}, Gbashi
        bike {formatXof(PRIX_GBASHI_BIKE_XOF[velo.gamme])} le dimanche sur commande, par personne. Les réservations déjà prises
        gardent leur montant.
      </p>

      {erreur && (
        <p role="alert" className="mt-2 text-[0.82rem] font-medium text-orange-sourd">
          {erreur}
        </p>
      )}
    </div>
  );
}
