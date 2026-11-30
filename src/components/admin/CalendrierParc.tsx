"use client";

import { useState } from "react";

import { ajouterJours, aujourdhui, listerJours } from "@/lib/dates";
import { seulementPayees } from "@/lib/reservations";
import { formatDateAvecJour, formatDateCourte, formatPlageReservation } from "@/lib/format";
import { DERNIERE_HEURE_REGLABLE } from "@/data/offres";

/**
 * Le début de la journée dessinée. Le comptoir accepte toute heure, mais
 * une location avant 6 h reste rare : la dessiner à partir de minuit
 * écraserait toutes les autres barres. Elle s'affiche alors depuis 6 h.
 */
const DEBUT_JOURNEE = 6;

/**
 * La fin de la journée dessinée : le dernier retour que les réglages
 * permettent (23 h). Une location rendue à 23 h, quand l'exploitant a réglé
 * ce retour, s'y voit en entier, comme une sortie Padel bike du soir.
 */
const FIN_JOURNEE = DERNIERE_HEURE_REGLABLE;
import type { Reservation, Velo } from "@/lib/types";

/**
 * Vue calendrier du parc (§2.2) : un vélo par ligne, un jour par colonne.
 *
 * C'est la lecture dont l'exploitant a besoin au comptoir, qui est
 * sorti, qui rentre quand, quel créneau reste libre, et c'est aussi la
 * vérification visuelle qu'aucune double réservation n'existe : deux
 * barres ne peuvent pas se superposer sur une même ligne.
 */

const LARGEUR_JOUR = 34;

/**
 * Le pas des flèches, sur tous les écrans : une semaine. La grille montre
 * 30 jours mais n'en laisse voir que 12 à 26 selon l'écran ; sur
 * téléphone, l'agenda montre justement une semaine.
 */
const SEMAINE = 7;

/** Une ligne de vélo : 44 px de haut, dont 8 px de marge en haut et en bas. */
const HAUTEUR_LIGNE = 44;
const MARGE_LIGNE = 8;
const ESPACE_COULOIRS = 2;

/** Ce qu'une barre gagne au plus de chaque côté sous le doigt : 24 px de large pour une sortie d'une heure. */
const MARGE_TACTILE = 5;

/** En dessous de cette largeur, une barre ne porte plus le nom du client (il reste dans l'infobulle et l'agenda). */
const LARGEUR_BARRE_NOMMEE = 40;

export function CalendrierParc({
  velos,
  reservations,
  nombreDeJours = 30,
}: {
  velos: Velo[];
  reservations: Reservation[];
  nombreDeJours?: number;
}) {
  const [decalage, setDecalage] = useState(0);

  const debut = ajouterJours(aujourdhui(), decalage);
  const jours = listerJours(debut, ajouterJours(debut, nombreDeJours - 1));
  const joursAgenda = jours.slice(0, SEMAINE);

  // Le calendrier du parc montre ce qui est réellement engagé. Un
  // panier non payé n'immobilise rien au-delà de quelques minutes.
  const actives = seulementPayees(reservations);

  // L'agenda du téléphone : les sorties de la semaine, jour par jour, des
  // vélos du parc. Une sortie de groupe tient sur une ligne, avec tous ses vélos.
  const idsDuParc = new Set(velos.map((velo) => velo.id));
  const sortiesDuParc = actives
    .filter((reservation) => reservation.lignes.some((ligne) => idsDuParc.has(ligne.veloId)))
    .sort((a, b) => (a.minuteDebut ?? a.heureDebut * 60) - (b.minuteDebut ?? b.heureDebut * 60));
  const agenda = joursAgenda.map((jour) => ({
    jour,
    sorties: sortiesDuParc.filter((reservation) => reservation.dateDebut <= jour && reservation.dateFin >= jour),
  }));
  const aLAtelier = velos.filter((velo) => velo.statut === "MAINTENANCE");

  return (
    <div className="rounded-[var(--radius-carte)] bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[1rem] font-bold uppercase tracking-tight">
            Calendrier du parc
          </h2>
          <p className="mt-1 text-[0.8rem] text-gris-cadre">
            {formatDateCourte(jours[0])} -{" "}
            <span className="sm:hidden">{formatDateCourte(joursAgenda[joursAgenda.length - 1])}</span>
            <span className="max-sm:hidden">{formatDateCourte(jours[jours.length - 1])}</span>
          </p>
        </div>
        {/* Sur téléphone, les flèches seules : les trois libellés complets
            ne tiennent pas dans la carte. */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDecalage((valeur) => valeur - SEMAINE)}
            aria-label="Semaine précédente"
            className="min-h-11 min-w-11 whitespace-nowrap rounded-full border border-noir-piste/20 px-3.5 py-1.5 text-[0.8rem] font-semibold transition-colors hover:bg-craie pointer-fine:min-h-0 pointer-fine:min-w-0"
          >
            ‹<span className="hidden sm:inline"> Précédent</span>
          </button>
          <button
            type="button"
            onClick={() => setDecalage(0)}
            disabled={decalage === 0}
            className="min-h-11 whitespace-nowrap rounded-full border border-noir-piste/20 px-3.5 py-1.5 text-[0.8rem] font-semibold transition-colors hover:bg-craie disabled:opacity-35 pointer-fine:min-h-0"
          >
            Aujourd&apos;hui
          </button>
          <button
            type="button"
            onClick={() => setDecalage((valeur) => valeur + SEMAINE)}
            aria-label="Semaine suivante"
            className="min-h-11 min-w-11 whitespace-nowrap rounded-full border border-noir-piste/20 px-3.5 py-1.5 text-[0.8rem] font-semibold transition-colors hover:bg-craie pointer-fine:min-h-0 pointer-fine:min-w-0"
          >
            <span className="hidden sm:inline">Suivant </span>›
          </button>
        </div>
      </div>

      {/* Sur téléphone, la grille ne laissait voir que trois à cinq jours,
          avec des barres de 16 px à viser au doigt : une liste jour par
          jour à la place, chaque sortie ouvre sa fiche. */}
      <div className="mt-5 sm:hidden">
        {aLAtelier.length > 0 && (
          <p className="mb-3 rounded-[var(--radius-bouton)] bg-craie-ombre/70 px-3 py-2 text-[0.8rem]">
            Immobilisé{aLAtelier.length > 1 ? "s" : ""} à l&apos;atelier&nbsp;: {aLAtelier.map((velo) => velo.nom).join(", ")}
          </p>
        )}
        {agenda.every(({ sorties }) => sorties.length === 0) ? (
          <p className="py-4 text-center text-[0.85rem] text-gris-cadre">Aucune sortie sur ces sept jours.</p>
        ) : (
          agenda.map(({ jour, sorties }) =>
            sorties.length === 0 ? null : (
              <section key={jour} className="border-t border-noir-piste/8 py-2 first:border-t-0">
                <h3 className="pt-1 text-[0.8rem] font-semibold first-letter:uppercase">{formatDateAvecJour(jour)}</h3>
                <ul>
                  {sorties.map((reservation) => (
                    <li key={reservation.id}>
                      <a
                        href={`/admin/reservations?detail=${reservation.reference}`}
                        className="flex min-h-11 items-center gap-3 py-1.5 text-[0.85rem]"
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            reservation.statut === "EN_COURS" ? "bg-orange-signal" : "bg-noir-releve"
                          }`}
                        />
                        <span className="w-[5.5rem] shrink-0 text-[0.8rem] tabular-nums">
                          {formatPlageReservation(reservation)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {reservation.lignes.map((ligne) => ligne.veloNom).join(", ")}
                          </span>
                          <span className="block text-[0.75rem] leading-snug text-gris-cadre [overflow-wrap:anywhere]">
                            {reservation.client.prenom} {reservation.client.nom}
                          </span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-gris-cadre">
                          ›
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          )
        )}
      </div>

      <div className="mt-6 overflow-x-auto max-sm:hidden">
        <div className="w-max min-w-full">
          {/* En-tête des jours */}
          <div className="flex border-b border-noir-piste/12 pb-2">
            <div className="sticky left-0 z-10 w-28 shrink-0 bg-white sm:w-[180px]" />
            {jours.map((jour) => {
              const jourSemaine = new Date(`${jour}T00:00:00Z`).getUTCDay();
              const weekend = jourSemaine === 0 || jourSemaine === 6;
              return (
                <div
                  key={jour}
                  style={{ width: LARGEUR_JOUR }}
                  className={`shrink-0 text-center text-[0.75rem] leading-tight ${
                    weekend ? "text-orange-sourd" : "text-gris-cadre"
                  }`}
                >
                  <span className="block">
                    {new Intl.DateTimeFormat("fr-FR", { weekday: "narrow", timeZone: "UTC" }).format(
                      new Date(`${jour}T00:00:00Z`),
                    )}
                  </span>
                  <span className="block font-semibold tabular-nums">{Number(jour.slice(8))}</span>
                </div>
              );
            })}
          </div>

          {/* Une ligne par vélo */}
          {velos.map((velo) => {
            const creneaux = actives
              .filter((reservation) => reservation.lignes.some((ligne) => ligne.veloId === velo.id))
              .map((reservation) => ({
                reservation,
                indexDebut: jours.indexOf(
                  reservation.dateDebut < jours[0] ? jours[0] : reservation.dateDebut,
                ),
                indexFin: jours.indexOf(
                  reservation.dateFin > jours[jours.length - 1]
                    ? jours[jours.length - 1]
                    : reservation.dateFin,
                ),
              }))
              .filter((creneau) => creneau.indexDebut >= 0 && creneau.indexFin >= creneau.indexDebut);
            const barres = disposerBarres(creneaux, jours.length * LARGEUR_JOUR);

            return (
              <div key={velo.id} className="flex items-center border-b border-noir-piste/8">
                {/* Le nom reste en place quand on fait glisser la grille,
                    les barres passent dessous : sans lui, on ne sait plus à
                    quel vélo appartient une barre. */}
                <div className="sticky left-0 z-10 w-28 shrink-0 bg-white py-2.5 pr-2 sm:w-[180px] sm:pr-4">
                  <p className="truncate text-[0.85rem] font-semibold">{velo.nom}</p>
                  <p className="text-[0.75rem] text-gris-cadre">
                    {velo.statut === "MAINTENANCE" ? "en entretien" : "en service"}
                  </p>
                </div>

                <div className="relative flex" style={{ height: HAUTEUR_LIGNE }}>
                  {jours.map((jour) => (
                    <div
                      key={jour}
                      style={{ width: LARGEUR_JOUR }}
                      className="shrink-0 border-l border-noir-piste/6"
                    />
                  ))}

                  {velo.statut === "MAINTENANCE" && (
                    <div
                      className="absolute inset-y-2 left-0 rounded-[var(--radius-bouton)] bg-craie-ombre/70 px-2 text-[0.7rem] leading-7"
                      style={{ width: jours.length * LARGEUR_JOUR - 2 }}
                    >
                      Immobilisé à l&apos;atelier
                    </div>
                  )}

                  {/* Une sortie d'une heure ne fait que 14 px. Deux sorties
                      qui se toucheraient passent sur deux couloirs, l'une
                      au-dessus de l'autre : aucune n'en cache une autre. Au
                      doigt, sur tablette, chaque barre se touche dans une
                      zone plus grande qu'elle, qui s'arrête à mi-chemin de
                      ses voisines. Pas d'overflow-hidden sur le lien, il la
                      rognerait. */}
                  {barres.map((barre) => {
                    const nommee = barre.couloirs === 1 && barre.width >= LARGEUR_BARRE_NOMMEE;
                    return (
                      <a
                        key={barre.reservation.id}
                        href={`/admin/reservations?detail=${barre.reservation.reference}`}
                        title={`${barre.reservation.reference} : ${barre.reservation.client.prenom} ${barre.reservation.client.nom} · ${formatPlageReservation(barre.reservation)}`}
                        className={`absolute flex items-center rounded-[var(--radius-bouton)] text-[0.7rem] font-semibold text-craie transition-opacity hover:opacity-85 ${
                          nommee ? "px-2" : ""
                        } ${barre.reservation.statut === "EN_COURS" ? "bg-orange-signal" : "bg-noir-releve"}`}
                        style={{ left: barre.left, width: barre.width, top: barre.top, height: barre.height }}
                      >
                        <span aria-hidden="true" className="absolute" style={barre.zone} />
                        <span className={nommee ? "truncate" : "sr-only"}>
                          {barre.reservation.client.prenom} {barre.reservation.client.nom[0]}.
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <p className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.75rem] text-gris-cadre">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-orange-signal" /> Location en cours
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-noir-releve" /> Réservation à venir
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-craie-ombre" /> Immobilisé à l&apos;atelier
        </span>
      </p>
    </div>
  );
}

/**
 * Place une barre de réservation dans la grille.
 *
 * Une journée n'appartient plus à une seule location : la barre occupe
 * donc la fraction du jour correspondant à ses heures, ce qui fait
 * apparaître côte à côte deux sorties du même vélo le même jour. Sans
 * cela, elles se superposeraient et la seconde serait invisible.
 *
 * La journée va de 6 h à 23 h : une location du soir saisie en espèces
 * s'y voit comme les autres.
 */
function positionBarre(creneau: {
  indexDebut: number;
  indexFin: number;
  reservation: { heureDebut: number; heureFin: number };
}): { left: number; width: number } {
  const amplitude = FIN_JOURNEE - DEBUT_JOURNEE;
  const debutRelatif = Math.max(0, creneau.reservation.heureDebut - DEBUT_JOURNEE) / amplitude;
  const finRelative = Math.min(amplitude, Math.max(1, creneau.reservation.heureFin - DEBUT_JOURNEE)) / amplitude;

  const gauche = (creneau.indexDebut + debutRelatif) * LARGEUR_JOUR;
  const droite = (creneau.indexFin + finRelative) * LARGEUR_JOUR;

  // Deux pixels de marge, et une largeur minimale pour qu'une location
  // d'une heure reste cliquable. Élargie, une sortie du soir déborderait
  // sur le lendemain : elle est ramenée dans sa journée.
  const largeur = Math.max(14, droite - gauche - 2);
  const gaucheMax = (creneau.indexFin + 1) * LARGEUR_JOUR - largeur - 1;
  return { left: Math.min(gauche + 1, gaucheMax), width: largeur };
}

/**
 * Range les barres d'un vélo en couloirs (8.2). Deux sorties du même jour,
 * élargies à 14 px, peuvent se recouvrir : la seconde passe sur un autre
 * couloir, dans la même ligne. Seules les barres d'un même groupe de
 * sorties qui se touchent partagent la hauteur ; une sortie seule garde
 * toute la hauteur de la ligne.
 *
 * Chaque barre reçoit aussi sa zone tactile, en décalages autour d'elle :
 * la hauteur de la ligne ou la part de son couloir et, de chaque côté,
 * `MARGE_TACTILE` au plus, sans dépasser la moitié de l'écart avec sa
 * voisine ni le bord de la grille. Deux zones ne se recouvrent jamais.
 */
function disposerBarres<T extends Parameters<typeof positionBarre>[0]>(
  creneaux: T[],
  largeurGrille: number,
): (T & {
  left: number;
  width: number;
  top: number;
  height: number;
  couloirs: number;
  zone: { top: number; right: number; bottom: number; left: number };
})[] {
  const barres = creneaux
    .map((creneau) => ({ ...creneau, ...positionBarre(creneau), couloir: 0, couloirs: 1 }))
    .sort((a, b) => a.left - b.left);
  let groupe: typeof barres = [];
  // Le bord droit de la dernière barre de chaque couloir, dans le groupe en cours.
  let finsDesCouloirs: number[] = [];
  const clore = () => {
    for (const barre of groupe) barre.couloirs = finsDesCouloirs.length;
    groupe = [];
    finsDesCouloirs = [];
  };
  for (const barre of barres) {
    // Un pixel d'écart au moins entre deux barres d'un même couloir.
    if (finsDesCouloirs.length > 0 && finsDesCouloirs.every((fin) => fin + 1 <= barre.left)) clore();
    let couloir = finsDesCouloirs.findIndex((fin) => fin + 1 <= barre.left);
    if (couloir === -1) couloir = finsDesCouloirs.length;
    finsDesCouloirs[couloir] = barre.left + barre.width;
    barre.couloir = couloir;
    groupe.push(barre);
  }
  clore();
  // D'un côté de la barre : la distance au bord de la grille, et l'écart avec
  // chaque barre, négatif pour celles qui ne sont pas de ce côté.
  const marge = (bord: number, ecarts: number[]) =>
    Math.min(MARGE_TACTILE, bord, ...ecarts.filter((ecart) => ecart >= 0).map((ecart) => ecart / 2));
  return barres.map((barre) => {
    const height = (HAUTEUR_LIGNE - 2 * MARGE_LIGNE - (barre.couloirs - 1) * ESPACE_COULOIRS) / barre.couloirs;
    const droite = barre.left + barre.width;
    const zone = {
      top: barre.couloir === 0 ? -MARGE_LIGNE : -ESPACE_COULOIRS / 2,
      right: -marge(largeurGrille - droite, barres.map((autre) => autre.left - droite)),
      bottom: barre.couloir === barre.couloirs - 1 ? -MARGE_LIGNE : -ESPACE_COULOIRS / 2,
      left: -marge(barre.left, barres.map((autre) => barre.left - autre.left - autre.width)),
    };
    return { ...barre, top: MARGE_LIGNE + barre.couloir * (height + ESPACE_COULOIRS), height, zone };
  });
}
