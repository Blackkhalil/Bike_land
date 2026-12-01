"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatHoraire, sortieDeLaReservation, texteOffertOctobreRose } from "@/data/octobre-rose";
import { estOffreGroupe, OFFRES_GROUPE } from "@/data/offres";
import { formatDate, formatXof, resumeOffre } from "@/lib/format";
import { aPreparerOffreGroupe, cocosDe } from "@/lib/reservations";
import type { Reservation } from "@/lib/types";

/** « (petit format) », « (grand format) » : le format des cocos, quand le calcul l'a noté. */
function formatCoco(coco: unknown): string {
  return coco === "petit" ? " (petit format)" : coco === "grand" ? " (grand format)" : "";
}

/**
 * Ce que le coordinateur doit faire concrètement, selon la formule et
 * selon le sens du mouvement.
 *
 * C'est le cœur de la fiche : les deux formules n'engagent pas les mêmes
 * gestes. Un road trip demande de préparer des cocos et des eaux ; une
 * location libre demande de réclamer une pièce d'identité, un engagement
 * signé et une caution en espèces (sauf réglée à 0 F), et de rendre la
 * pièce et la caution au retour.
 */
function consignes(reservation: Reservation, sens: "depart" | "retour"): string[] {
  if (reservation.offre === "octobre-rose") {
    const n = reservation.nombrePersonnes;
    if (sens === "retour") return [`Récupérer ${n > 1 ? `les ${n} vélos et casques` : "le vélo et le casque"}.`];
    const sortie = sortieDeLaReservation(reservation);
    return [
      `Remettre ${n} vélo${n > 1 ? "s" : ""} et ${n} casque${n > 1 ? "s" : ""} au rassemblement${
        sortie ? ` de ${formatHoraire(sortie.rassemblement)}, départ ${formatHoraire(sortie.depart)}` : ""
      } : sortie Octobre rose.`,
      `Prévoir ${texteOffertOctobreRose(n)}, offerts.`,
      "Aucune caution : la sortie est encadrée.",
    ];
  }
  if (estOffreGroupe(reservation.offre)) {
    const n = reservation.nombrePersonnes;
    if (sens === "retour") {
      return [
        `Récupérer ${n > 1 ? `les ${n} vélos et casques` : "le vélo et le casque"}.`,
        "Retour en retard : notez les minutes sur la fiche de la réservation, la pénalité se paie en espèces.",
      ];
    }
    // Ce que le calcul a prévu pour ce groupe, figé à la réservation.
    const prevu = aPreparerOffreGroupe(reservation);
    const aPrevoir = [
      prevu.cocos > 0 ? `${prevu.cocos} coco${prevu.cocos > 1 ? "s" : ""}${formatCoco(reservation.offreDetails?.coco)}` : null,
      prevu.gateaux > 0 ? `${prevu.gateaux} gâteau${prevu.gateaux > 1 ? "x" : ""}` : null,
      prevu.eaux > 0 ? `${prevu.eaux} bouteille${prevu.eaux > 1 ? "s" : ""} d'eau` : null,
    ].filter((element): element is string => element !== null);
    return [
      `Préparer ${n} vélo${n > 1 ? "s" : ""} et ${n} casque${n > 1 ? "s" : ""} : ${OFFRES_GROUPE[reservation.offre].nom}.`,
      ...(aPrevoir.length > 0
        ? [`Prévoir ${aPrevoir.length > 1 ? `${aPrevoir.slice(0, -1).join(", ")} et ${aPrevoir[aPrevoir.length - 1]}` : aPrevoir[0]}.`]
        : []),
      ...(reservation.offreDetails?.accompagnateur ? ["Un accompagnateur part avec le groupe."] : []),
    ];
  }
  if (reservation.offre === "gbashi-bike" || reservation.offre === "padel-bike") {
    const n = reservation.nombrePersonnes;
    if (sens === "retour") return [`Récupérer ${n > 1 ? `les ${n} vélos et casques` : "le vélo et le casque"}.`];
    const gbashi = reservation.offre === "gbashi-bike";
    const cocos = cocosDe(reservation);
    return [
      `Préparer ${n} vélo${n > 1 ? "s" : ""} et ${n} casque${n > 1 ? "s" : ""} : ${gbashi ? "Gbashi bike" : "Padel bike"}, sur commande.`,
      gbashi
        ? `Prévoir ${cocos} coco${cocos > 1 ? "s" : ""} et ${n} eau${n > 1 ? "x" : ""}, et le matériel de la séance de sport.`
        : "Le groupe roule jusqu'au terrain de padel, puis le padel.",
      "Aucune caution : la sortie est encadrée.",
    ];
  }
  if (reservation.offre === "road-trip") {
    if (sens === "retour") return ["Récupérer le vélo, le casque et le kit."];
    const n = reservation.nombrePersonnes;
    // Deux cocos par personne, comme le devis les promet au client.
    const cocos = cocosDe(reservation);
    return [
      `Préparer ${n} vélo${n > 1 ? "s" : ""}, ${n} casque${n > 1 ? "s" : ""} et le kit de réparation.`,
      `Prévoir ${cocos} coco${cocos > 1 ? "s" : ""} et ${n} eau${n > 1 ? "x" : ""}.`,
      "Aucune caution : le matériel reste sous votre garde pendant la sortie.",
    ];
  }

  // À plusieurs, un vélo par personne : la caution est celle de tous les vélos.
  const nombreVelos = reservation.lignes.length;
  if (sens === "retour") {
    return [
      nombreVelos > 1
        ? `Contrôler l'état des ${nombreVelos} vélos avant de rendre quoi que ce soit.`
        : "Contrôler l'état du vélo avant de rendre quoi que ce soit.",
      reservation.cautionXof > 0
        ? `Rendre la caution de ${formatXof(reservation.cautionXof)} et la pièce d'identité.`
        : "Rendre la pièce d'identité.",
    ];
  }
  return [
    ...(nombreVelos > 1 ? [`Remettre ${nombreVelos} vélos et ${nombreVelos} casques.`] : []),
    "Vérifier la pièce d'identité (CIP) et la garder jusqu'au retour du vélo.",
    "Faire signer l'engagement de restitution sur papier.",
    ...(reservation.cautionXof > 0
      ? [`Encaisser la caution de ${formatXof(reservation.cautionXof)} en espèces.`]
      : []),
    `Retour attendu après ${reservation.dureeHeures ?? "?"} h.`,
  ];
}

/**
 * Une ligne de la fiche du jour.
 *
 * Conçue pour un téléphone tenu d'une main : le nom en gros, le numéro
 * appelable d'un geste, et un seul bouton d'action à la fois, celui de
 * l'étape où en est réellement la réservation.
 */
function Ligne({
  reservation,
  sens,
  onFait,
}: {
  reservation: Reservation;
  sens: "depart" | "retour";
  onFait: (reference: string, action: "depart" | "retour") => void;
}) {
  const velos = reservation.lignes.map((ligne) => ligne.veloNom).join(", ");
  const telephone = reservation.client.telephone;
  const aFaire = consignes(reservation, sens);
  const locationLibre = reservation.offre === "location-libre";

  // L'action proposée dépend de l'état réel, jamais des dates : une
  // réservation confirmée attend un départ, une en cours attend un
  // retour, une terminée n'attend plus rien.
  const action =
    reservation.statut === "CONFIRMEE"
      ? ("depart" as const)
      : reservation.statut === "EN_COURS"
        ? ("retour" as const)
        : null;

  return (
    <li className="rounded-[var(--radius-carte)] border border-noir-piste/10 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="titre-editorial text-[1.35rem]">
            {reservation.client.prenom} {reservation.client.nom}
          </p>
          <p className="mt-1 text-[0.9rem] font-semibold">{resumeOffre(reservation)}</p>
          <p className="mt-0.5 text-[0.9rem] text-gris-cadre">{velos}</p>
          <p className="mt-0.5 font-mono text-[0.78rem] text-gris-cadre">
            {reservation.reference}
          </p>
        </div>

        {reservation.statut === "TERMINEE" && (
          <span className="rounded-full bg-vert-lagune/15 px-3 py-1 text-[0.75rem] font-semibold text-vert-lagune">
            Rendu
          </span>
        )}
        {reservation.statut === "EN_COURS" && (
          <span className="rounded-full bg-orange-signal/15 px-3 py-1 text-[0.75rem] font-semibold text-orange-sourd">
            Sorti
          </span>
        )}
      </div>

      {/* La location libre engage du liquide et une pièce d'identité : elle
          est signalée d'un liseré orange pour qu'on ne la confonde pas, en
          plein soleil et à une main, avec un simple road trip. */}
      <ul
        className={`mt-3 space-y-1.5 rounded-[var(--radius-bouton)] px-3 py-2.5 text-[0.85rem] leading-relaxed ${
          locationLibre ? "border-l-4 border-orange-signal bg-orange-signal/10" : "bg-craie"
        }`}
      >
        {aFaire.map((consigne) => (
          <li key={consigne} className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-[0.15rem] shrink-0 text-gris-cadre">
              •
            </span>
            {consigne}
          </li>
        ))}
      </ul>

      {reservation.message && (
        <p className="mt-3 rounded-[var(--radius-bouton)] bg-craie px-3 py-2 text-[0.85rem] leading-relaxed [overflow-wrap:anywhere]">
          <span className="text-gris-cadre">Message&nbsp;: </span>
          {reservation.message}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {telephone && (
          <a
            href={`tel:${telephone.replace(/\s/g, "")}`}
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-bouton)] border border-noir-piste/20 px-4 text-[0.88rem] font-semibold"
          >
            Appeler
          </a>
        )}
        {action && (
          <button
            type="button"
            onClick={() => onFait(reservation.reference, action)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-bouton)] bg-orange-signal px-5 text-[0.9rem] font-semibold text-noir-piste transition-colors hover:bg-orange-vif"
          >
            {action === "depart" ? "Vélo remis au client" : "Vélo rendu"}
          </button>
        )}
        {/* Une offre de groupe rentrée en retard : les minutes se notent sur
            la fiche de la réservation, qui calcule la pénalité. */}
        {sens === "retour" && estOffreGroupe(reservation.offre) && (
          <Link
            href={`/admin/reservations?detail=${encodeURIComponent(reservation.reference)}`}
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-bouton)] border border-noir-piste/20 px-4 text-[0.88rem] font-semibold"
          >
            Minutes de retard
          </Link>
        )}
      </div>
    </li>
  );
}

export function FicheDuJour({
  jour,
  departs,
  retours,
}: {
  jour: string;
  departs: Reservation[];
  retours: Reservation[];
}) {
  const routeur = useRouter();
  const [enCours, demarrerTransition] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  const marquer = async (reference: string, action: "depart" | "retour") => {
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/reservations/${reference}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!reponse.ok) {
        const donnees = await reponse.json().catch(() => ({}));
        setErreur(donnees.erreur ?? "L'enregistrement a échoué.");
        return;
      }
      // Le serveur est la seule source de vérité : on relit plutôt que
      // de deviner le nouvel état côté navigateur.
      demarrerTransition(() => routeur.refresh());
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
    }
  };

  const rien = departs.length === 0 && retours.length === 0;

  return (
    <div className={`max-w-3xl ${enCours ? "opacity-60 transition-opacity" : "transition-opacity"}`}>
      <header>
        <h1 className="titre-editorial text-[2rem]">La sortie du jour</h1>
        <p className="mt-2 text-[0.92rem] text-gris-cadre">{formatDate(jour)}</p>
      </header>

      {erreur && (
        <p
          role="alert"
          className="mt-6 rounded-[var(--radius-carte)] border-l-4 border-orange-signal bg-white px-4 py-3 text-[0.9rem]"
        >
          {erreur}
        </p>
      )}

      {rien ? (
        <p className="mt-8 rounded-[var(--radius-carte)] border border-noir-piste/10 bg-white px-5 py-10 text-center text-[0.95rem] leading-relaxed text-gris-cadre">
          Aucun départ ni retour aujourd&apos;hui.
          <br />
          Rien à préparer.
        </p>
      ) : (
        <>
          {departs.length > 0 && (
            <section className="mt-8" aria-labelledby="titre-departs">
              <h2 id="titre-departs" className="titre-editorial text-[1.3rem]">
                À remettre ({departs.length})
              </h2>
              <ul className="mt-4 space-y-3">
                {departs.map((reservation) => (
                  <Ligne
                    key={reservation.id}
                    reservation={reservation}
                    sens="depart"
                    onFait={marquer}
                  />
                ))}
              </ul>
            </section>
          )}

          {retours.length > 0 && (
            <section className="mt-10" aria-labelledby="titre-retours">
              <h2 id="titre-retours" className="titre-editorial text-[1.3rem]">
                À récupérer ({retours.length})
              </h2>
              <ul className="mt-4 space-y-3">
                {retours.map((reservation) => (
                  <Ligne
                    key={reservation.id}
                    reservation={reservation}
                    sens="retour"
                    onFait={marquer}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
