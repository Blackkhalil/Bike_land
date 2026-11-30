"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Bouton, BoutonLien } from "@/components/Bouton";
import { RoadTripEnGroupe } from "@/components/offres-groupe/RoadTripEnGroupe";
import {
  creneauDuJour,
  formatHeure,
  GAMMES,
  MESSAGE_LOCATION_LIBRE_FERMEE,
  noteDepartsHorsGamme,
  prixEntreeLocation,
  sortieEncadreeDe,
  SUITE_LOCATION_LIBRE_FERMEE,
  TITRE_LOCATION_LIBRE_FERMEE,
  type GammeVelo,
} from "@/data/offres";
import { CLE_CHOIX_PRODUIT } from "@/data/produits";
import { formatDate, formatXof } from "@/lib/format";
import type { CodeOffre } from "@/lib/types";
import type { DateISO } from "@/lib/dates";
import { Calendrier } from "./Calendrier";
import type { CreneauProposable } from "./TunnelReservation";
import { DepartComplet, departsDansLOrdre, premierDepart } from "./DepartComplet";
import { NoteHoraires, useReservationsOuvertes } from "./NoteHoraires";
import { site } from "@/lib/site";

/**
 * Encart de réservation d'une gamme.
 *
 * Le client choisit une gamme, pas un vélo : un vélo libre de la gamme lui
 * est attribué à la réservation, et réglé à sa taille au départ. Il ne
 * reste qu'à dire comment et quand, et « quand » ne veut pas dire la même
 * chose selon la formule, d'où le choix en tête d'encart :
 *
 *  - **Road trip** : la sortie est encadrée et part en groupe. Il n'y a
 *    donc rien à choisir d'autre que le créneau, le samedi matin (le
 *    dimanche, Gbashi bike se commande sur WhatsApp) : un calendrier laisserait croire
 *    qu'on peut partir un mardi.
 *  - **Location libre** : le calendrier a tout son sens. Un jour n'y est
 *    barré que si tous les vélos de la gamme sont pris. L'heure de départ
 *    se choisit à l'étape suivante, une fois la durée connue.
 */
export function WidgetReservation({
  gamme,
  joursPleins,
  joursEntames,
  creneaux,
  complets,
  velosEnEtat,
  aucunVelo = false,
  roadTripEnGroupe = false,
  locationLibre = true,
  prixHeure,
}: {
  gamme: GammeVelo;
  /**
   * Les jours sans plus aucun départ de location libre en ligne dans la
   * gamme, et ceux qui en ont perdu, calculés par le serveur sur les heures
   * réglées et les sorties réservées (`calendrierDeLaGamme`).
   */
  joursPleins: DateISO[];
  joursEntames: DateISO[];
  /** Les départs encadrés, calculés côté serveur : le samedi, aujourd'hui. */
  creneaux: CreneauProposable[];
  /** Les départs fermés par l'exploitant, montrés « Sold out » (voir `departsComplets`). */
  complets: CreneauProposable[];
  /** Les vélos de la gamme en état : le road trip demande un groupe de dix, un vélo par personne. */
  velosEnEtat: number;
  /** Tous les vélos de la gamme sont à l'atelier : rien à réserver. */
  aucunVelo?: boolean;
  /**
   * Interrupteur « Offres de groupe » ouvert (décision 1) : le road trip ne
   * se réserve plus par gamme ; un mot et un bouton ouvrent le chatbot sur
   * le road trip en groupe. Faux : l'encart d'avant, à l'identique.
   */
  roadTripEnGroupe?: boolean;
  /**
   * La location libre se réserve-t-elle en ligne ? Fermée depuis le tableau
   * de bord : l'encart ne la propose plus, et le dit. Le road trip de la
   * gamme, s'il y en a un, reste proposé.
   */
  locationLibre?: boolean;
  /** Le prix d'entrée de la gamme, d'après la grille réglée dans l'administration. */
  prixHeure?: number;
}) {
  const routeur = useRouter();
  const nom = GAMMES.find((entree) => entree.code === gamme)?.nom ?? gamme;

  /**
   * Jour pré-rempli, lu dans l'adresse, paramètre `debut`.
   *
   * Lu ici, dans le navigateur, et non dans la page : un composant
   * serveur qui consulte les paramètres d'URL force Next à reconstruire
   * la page à chaque visite. Pour deux paramètres facultatifs, la page
   * cessait d'être cachable et s'effondrait sous la charge.
   */
  const parametres = useSearchParams();
  const jourDemande = parametres.get("debut");
  // La sortie encadrée que la gamme réserve en ligne : le road trip du
  // samedi ; aucune pour le Classique (Gbashi bike se commande sur WhatsApp).
  const sortie = roadTripEnGroupe ? null : sortieEncadreeDe(gamme, velosEnEtat);
  const horsGamme = roadTripEnGroupe ? null : noteDepartsHorsGamme(gamme, velosEnEtat);
  // Un jour demandé qui tombe sur un départ encadré en ligne le
  // présélectionne. S'il n'est plus proposé (complet, ou clos la veille à
  // 22 h), c'est le même créneau la semaine suivante, et non le premier de
  // la liste. Un dimanche n'en présélectionne aucun : Gbashi bike ne se
  // réserve plus en ligne.
  const codeDemande = jourDemande
    ? (creneaux.find((item) => item.date === jourDemande) ??
        creneaux.find((item) => item.code === creneauDuJour(jourDemande)?.code))?.code
    : undefined;
  // L'encart s'ouvre sur le road trip quand la gamme le roule. Une gamme
  // dont la seule sortie porte un autre nom s'ouvre sur la location libre,
  // sauf si l'adresse demande un départ qu'elle roule. Le Classique, sans
  // sortie encadrée en ligne, s'ouvre toujours sur la location libre.
  const [offre, setOffre] = useState<CodeOffre>(
    sortie && (sortie.nom === "Road trip" || codeDemande || !locationLibre) ? "road-trip" : "location-libre",
  );
  const [jour, setJour] = useState<DateISO | null>(jourDemande);
  const [creneauChoisi, setCreneauChoisi] = useState<string>(
    codeDemande ?? premierDepart(creneaux)?.code ?? "",
  );

  // Le produit choisi sur la page Nos produits, ou ici sur une autre gamme,
  // retenu le temps de la visite. Lu après le premier rendu : le serveur
  // n'en sait rien. Un jour dans l'adresse garde la main sur le départ.
  useEffect(() => {
    const lecture = setTimeout(() => {
      let choix: string | null = null;
      try {
        choix = window.sessionStorage.getItem(CLE_CHOIX_PRODUIT);
      } catch {
        return;
      }
      if (choix === "location-libre") {
        if (locationLibre) setOffre("location-libre");
      } else if (!codeDemande && choix && creneaux.some((item) => item.code === choix)) {
        setCreneauChoisi(choix);
        setOffre("road-trip");
      }
    }, 0);
    return () => clearTimeout(lecture);
  }, [codeDemande, creneaux, locationLibre]);

  const retenir = (choix: string) => {
    try {
      window.sessionStorage.setItem(CLE_CHOIX_PRODUIT, choix);
    } catch {
      // Stockage indisponible : le choix vaut pour cette page seulement.
    }
  };
  const ouvertes = useReservationsOuvertes();
  // Seul le road trip ferme la nuit : la location libre se réserve à
  // toute heure.
  const fermeLaNuit = offre === "road-trip" && ouvertes === false;
  const [redirection, setRedirection] = useState(false);

  const creneau = creneaux.find((item) => item.code === creneauChoisi);

  // Ce qu'il manque encore pour pouvoir continuer, selon la formule.
  const pretAContinuer = offre === "road-trip" ? Boolean(creneau) : Boolean(jour);

  const continuer = () => {
    if (!pretAContinuer) return;
    setRedirection(true);

    // On transmet la formule autant que la date : sans elle, l'étape
    // suivante retomberait sur sa valeur par défaut et déplacerait le
    // client sur un autre jour que celui qu'il vient de choisir.
    const parametres =
      offre === "road-trip" && creneau
        ? `debut=${creneau.date}&fin=${creneau.date}&heure=${creneau.heureDebut}`
        : `debut=${jour}&fin=${jour}`;

    routeur.push(`/reservation?gamme=${gamme.toLowerCase()}&offre=${offre}&${parametres}`);
  };

  return (
    // Rembourrage resserré sous 360 px : les colonnes du calendrier et ses
    // flèches de 44 px gardent leur place.
    <div className="rounded-[var(--radius-bloc)] border border-noir-piste/10 bg-white p-4 text-noir-piste min-[360px]:p-6 sm:p-7">
      {aucunVelo ? (
        <div className="rounded-[var(--radius-carte)] bg-orange-signal/15 p-5 text-[0.9rem] leading-relaxed text-orange-sourd">
          Tous les vélos {nom} sont à l&apos;atelier en ce moment. Choisissez une autre gamme, ou
          écrivez-nous pour savoir quand ils repartent.
        </div>
      ) : !locationLibre && !sortie ? (
        // La location libre en ligne fermée, et pas de road trip pour cette
        // gamme : rien à réserver ici, l'encart dit où aller.
        <div>
          <p className="text-[0.95rem] font-semibold">{TITRE_LOCATION_LIBRE_FERMEE}</p>
          <p className="mt-2 text-[0.86rem] leading-relaxed text-gris-cadre">{SUITE_LOCATION_LIBRE_FERMEE}</p>
          {roadTripEnGroupe && <RoadTripEnGroupe />}
          <BoutonLien href="/produits" variante={roadTripEnGroupe ? "contour" : "primaire"} taille="lg" className="mt-4 w-full">
            Voir nos sorties
          </BoutonLien>
        </div>
      ) : (
        <>
          {/* ----------------------------------------- Choix de formule */}
          <fieldset>
            <legend className="text-[0.95rem] font-semibold">Comment voulez-vous rouler&nbsp;?</legend>
            {/* Une seule formule (le road trip passé en groupe, ou la location
                libre fermée) : sa carte prend toute la largeur, sans moitié vide. */}
            <div className={`mt-3 grid gap-2 ${sortie && locationLibre ? "sm:grid-cols-2" : ""}`}>
              {(
                [
                  ...(sortie
                    ? [
                        {
                          code: "road-trip" as const,
                          // « Road trip », ou « Gbashi bike » pour le Classique.
                          titre: sortie.nom,
                          detail: `${sortie.avantPrix} ${formatXof(sortie.prixMinimum)} / pers., encadré`,
                        },
                      ]
                    : []),
                  // Fermée en ligne depuis le tableau de bord : plus proposée.
                  ...(locationLibre
                    ? [
                        {
                          code: "location-libre" as const,
                          titre: "Location libre",
                          detail: `dès ${formatXof(prixHeure ?? prixEntreeLocation(gamme))} l'heure`,
                        },
                      ]
                    : []),
                ]
              ).map((item) => {
                const actif = offre === item.code;
                return (
                  <label
                    key={item.code}
                    className={`cursor-pointer rounded-[var(--radius-bouton)] border px-4 py-3 transition-colors ${
                      actif
                        ? "border-orange-signal bg-orange-signal/10"
                        : "border-noir-piste/20 bg-craie hover:border-noir-piste/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="formule"
                      checked={actif}
                      onChange={() => {
                        setOffre(item.code);
                        retenir(item.code === "location-libre" ? item.code : creneauChoisi);
                      }}
                      className="sr-only"
                    />
                    <span className="block font-semibold">{item.titre}</span>
                    <span className="mt-0.5 block text-[0.76rem] text-gris-cadre">{item.detail}</span>
                  </label>
                );
              })}
            </div>
            {/* Le Classique : le road trip du samedi n'est pas pour lui. */}
            {horsGamme && <p className="mt-2.5 text-[0.78rem] leading-relaxed text-gris-cadre">{horsGamme}</p>}
            {!locationLibre && (
              <p className="mt-2.5 text-[0.78rem] leading-relaxed text-gris-cadre">{MESSAGE_LOCATION_LIBRE_FERMEE}</p>
            )}
            {/* Décision 1 : le road trip du week-end se réserve en groupe, toutes gammes. */}
            {roadTripEnGroupe && <RoadTripEnGroupe />}
          </fieldset>

          {/* ------------------------------- Road trip : créneaux fixes */}
          {offre === "road-trip" ? (
            <fieldset className="mt-6">
              <legend className="text-[0.95rem] font-semibold">Quel départ&nbsp;?</legend>
              <p className="mt-1.5 text-[0.78rem] leading-relaxed text-gris-cadre">
                La sortie part en groupe, avec un coordinateur qui ouvre la route.
              </p>
              <div className="mt-3 space-y-2">
                {creneaux.length === 0 && (
                  <p className="rounded-[var(--radius-carte)] border border-noir-piste/15 bg-white px-4 py-3 text-[0.85rem] leading-relaxed">
                    {complets.length > 0
                      ? `Les prochains départs de ${sortie?.nomDansLaPhrase ?? "road trip"} sont sold out. `
                      : `Aucun départ de ${sortie?.nomDansLaPhrase ?? "road trip"} n'est ouvert à la réservation en ce moment\u00a0: les prochaines sorties sont complètes. `}
                    {locationLibre ? "La location libre reste possible, ou appelez-nous au " : "Appelez-nous au "}
                    <span className="whitespace-nowrap">{site.telephone}</span>.
                  </p>
                )}
                {departsDansLOrdre(creneaux, complets).map(({ depart: item, complet }) => {
                  if (complet) {
                    return <DepartComplet key={`complet-${item.code}-${item.date}`} depart={item} />;
                  }
                  const actif = creneauChoisi === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setCreneauChoisi(item.code);
                        retenir(item.code);
                      }}
                      aria-pressed={actif}
                      className={`w-full rounded-[var(--radius-bouton)] border px-4 py-3 text-left transition-colors ${
                        actif
                          ? "border-orange-signal bg-orange-signal text-noir-piste"
                          : "border-noir-piste/20 bg-craie hover:border-noir-piste/50"
                      }`}
                    >
                      <span className="block font-semibold">
                        {item.libelle} {formatDate(item.date)}
                      </span>
                      <span className="mt-0.5 block text-[0.78rem] opacity-75">
                        {formatHeure(item.heureDebut)} - {formatHeure(item.heureFin)}
                        {item.produit && ` · ${item.produit}, sport devant la plage`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <div className="mt-6">
              <p className="text-[0.95rem] font-semibold">Quel jour voulez-vous rouler&nbsp;?</p>
              <div className="mt-4">
                <Calendrier
                  joursPleins={joursPleins}
                  joursEntames={joursEntames}
                  debut={jour}
                  fin={null}
                  nombreDeMois={1}
                  onChange={(nouveauJour) => setJour(nouveauJour)}
                />
              </div>
            </div>
          )}

          <NoteHoraires offre={offre} locationLibre={locationLibre} className="mt-6" />

          <Bouton
            onClick={continuer}
            disabled={!pretAContinuer || redirection || fermeLaNuit}
            taille="lg"
            className="mt-3 w-full"
          >
            {redirection
              ? "Un instant…"
              : offre === "road-trip" && creneaux.length === 0 && complets.length > 0
                ? "Sold out"
                : fermeLaNuit
                  ? "Réservations fermées"
                  : offre === "road-trip" && creneaux.length === 0
                    ? "Aucun départ ouvert"
                    : !pretAContinuer
                      ? "Choisissez un jour"
                      : `Réserver un vélo ${nom}`}
          </Bouton>

          <p className="mt-3 text-center text-[0.76rem] text-gris-cadre">
            Aucun compte à créer. Durée, heure, nombre de vélos et paiement à l&apos;étape suivante.
          </p>
        </>
      )}
    </div>
  );
}
