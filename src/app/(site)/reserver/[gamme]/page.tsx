import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { classesBouton } from "@/components/Bouton";
import { CarteVelo } from "@/components/CarteVelo";
import { DonneesStructurees } from "@/components/DonneesStructurees";
import { WidgetReservation } from "@/components/reservation/WidgetReservation";
import { Pastille, Section, TitreSection } from "@/components/ui";
import {
  creneauxDisponibles,
  departsComplets,
  dureesEnClair,
  GAMME_LA_PLUS_PRISE,
  GAMMES,
  locationLibreEnLigne,
  noteDepartsHorsGamme,
  prixEntreeLocation,
  sortieEncadreeDe,
  velosEnEtatDe,
} from "@/data/offres";
import { REGLAGES_PAR_DEFAUT } from "@/data/reglages";
import { depot } from "@/lib/db";
import { filDAriane } from "@/lib/donnees-structurees";
import { formatXof } from "@/lib/format";
import { calendrierDeLaGamme, departsDeLaGamme, lireOuverture } from "@/lib/ouverture";
import { offresGroupeEnVente } from "@/lib/offres-groupe/vitrine";
import { lireReglages } from "@/lib/reglages";
import { DESCRIPTION_MAX, metadonneesPage, premierQuiTient } from "@/lib/seo";

type Params = Promise<{ gamme: string }>;

/** « premium » dans l'adresse, la gamme PREMIUM dans les données. */
function gammeDeLAdresse(segment: string) {
  return GAMMES.find((gamme) => gamme.code.toLowerCase() === segment.toLowerCase()) ?? null;
}

/**
 * Régénérée au plus une fois par minute : le calendrier y barre les jours
 * où tous les vélos de la gamme sont pris. La disponibilité réelle se joue
 * dans le tunnel et, en dernier ressort, dans la transaction qui écrit.
 */
export const revalidate = 60;

export function generateStaticParams() {
  return GAMMES.map((gamme) => ({ gamme: gamme.code.toLowerCase() }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const gamme = gammeDeLAdresse((await params).gamme);
  if (!gamme) return { title: "Gamme introuvable" };
  // Le prix d'entrée de la grille réglée dans l'administration, tant que la
  // location libre se réserve en ligne : fermée, la description ne l'annonce plus.
  const [reglages, ouverture] = await Promise.all([lireReglages().catch(() => REGLAGES_PAR_DEFAUT), lireOuverture()]);
  const locationLibre = locationLibreEnLigne(ouverture);
  const heure = formatXof(prixEntreeLocation(gamme.code, reglages.locationLibre.grille));
  // Le road trip encadré du samedi, en groupe de dix au moins : pour une
  // gamme qui a ce prix et assez de vélos en état (le Premium). Sinon (le
  // Classique, le Prestige), la description dit la durée et la machine.
  const sortie = sortieEncadreeDe(gamme.code, velosEnEtatDe(gamme.code, await depot.listerVelos()));
  const prixSortie = sortie ? formatXof(sortie.prixMinimum) : "";
  const quoi = sortie ? (sortie.nom === "Road trip" ? "road trip encadré" : sortie.nom) : "";
  const machine = gamme.machine.charAt(0).toLowerCase() + gamme.machine.slice(1);
  const enSortie = sortie
    ? `, ou en ${quoi} ${sortie.avantPrix} ${prixSortie} par personne`
    : reglages.locationLibre.grille[gamme.code].length > 1
      ? `, ${dureesEnClair(reglages.locationLibre.grille[gamme.code])} : ${machine}`
      : ` : ${machine}`;
  const enSortieCourt = sortie ? `, ${quoi} ${sortie.avantPrix} ${prixSortie} par personne` : "";
  // Fermée en ligne : la sortie de la gamme s'il y en a une, sinon la machine.
  const sansLocation = sortie
    ? [
        `Vélo ${gamme.nom} à Cotonou, en ${quoi} ${sortie.avantPrix} ${prixSortie} par personne. Réservez en ligne, payez en Mobile Money.`,
        `Vélo ${gamme.nom} à Cotonou, en ${quoi} ${sortie.avantPrix} ${prixSortie} par personne.`,
      ]
    : [`Vélo ${gamme.nom} à Cotonou, sur la route des Pêches : ${machine}.`, `Vélo ${gamme.nom} à Cotonou, sur la route des Pêches.`];
  return metadonneesPage({
    titre: `Location de vélo ${gamme.nom} à Cotonou`,
    description: premierQuiTient(
      locationLibre
        ? [
            `Vélo ${gamme.nom} à louer à Cotonou dès ${heure} l'heure${enSortie}. Réservez en ligne, payez en Mobile Money.`,
            `Vélo ${gamme.nom} à louer à Cotonou dès ${heure} l'heure${enSortie}. Réservation en ligne.`,
            `Vélo ${gamme.nom} à louer à Cotonou dès ${heure} l'heure${enSortieCourt}.`,
          ]
        : sansLocation,
      DESCRIPTION_MAX,
    ),
    chemin: `/reserver/${gamme.code.toLowerCase()}`,
  });
}

/**
 * La réservation d'une gamme : c'est là que mène chacune des trois gammes
 * de « Nos vélos ».
 *
 * Le client ne choisit plus un vélo : il choisit une gamme, qui fixe le
 * prix, puis sa formule (road trip ou location libre) et son jour. Les
 * vélos de la gamme libres sur son créneau lui sont attribués à la
 * réservation, un par personne, et réglés à sa taille au départ. Les
 * photos des vélos restent sous l'encart : on voit sur quoi on roulera.
 */
export default async function PageReserverGamme({ params }: { params: Params }) {
  const gamme = gammeDeLAdresse((await params).gamme);
  if (!gamme) notFound();

  const [parc, ouverture, reglages] = await Promise.all([depot.listerVelos(), lireOuverture(), lireReglages()]);
  // Le prix d'entrée de la gamme, d'après la grille réglée dans l'administration.
  const prixHeure = prixEntreeLocation(gamme.code, reglages.locationLibre.grille);
  // Offres de groupe ouvertes (décision 1) : le road trip par gamme ne se
  // réserve plus ici, il passe en groupe, toutes gammes, avec le chatbot.
  const roadTripEnGroupe = (await offresGroupeEnVente(ouverture)) !== null;
  // La location libre en ligne, fermée depuis le tableau de bord : ni prix à
  // l'heure, ni calendrier ; l'encart le dit et renvoie aux sorties.
  const locationLibre = locationLibreEnLigne(ouverture);
  const deLaGamme = parc.filter((velo) => velo.gamme === gamme.code);
  const enEtat = deLaGamme.filter((velo) => velo.statut !== "MAINTENANCE" && velo.statut !== "RETIRE");

  // Le calendrier ne barre un jour que s'il n'y reste aucun départ de
  // location libre en ligne : tous les vélos de la gamme pris sur toutes les
  // heures proposées ce jour-là (dès 7 h le week-end, jusqu'au dernier départ
  // réglé), une sortie en groupe réservée sur celles qui restent, ou le jour
  // fermé depuis le tableau de bord.
  const calendrier =
    locationLibre && enEtat.length > 0
      ? await calendrierDeLaGamme(gamme.code, enEtat, ouverture, reglages.locationLibre)
      : { pleins: [], entames: [] };

  // Les départs encadrés : complets pour la gamme, ils s'affichent « Sold out ».
  const maintenant = new Date();
  const departs = roadTripEnGroupe
    ? { creneaux: [], complets: [] }
    : await departsDeLaGamme(gamme.code, creneauxDisponibles(maintenant, ouverture), departsComplets(maintenant, ouverture));

  const lePlusPris = gamme.code === GAMME_LA_PLUS_PRISE;
  const autres = GAMMES.filter((autre) => autre.code !== gamme.code);
  const nombre = deLaGamme.length;
  const sortie = roadTripEnGroupe ? null : sortieEncadreeDe(gamme.code, enEtat.length);
  // Sans location libre ni road trip, rien ne se réserve dans cette gamme :
  // la page présente les vélos, sans parler de créneau.
  const reservable = locationLibre || sortie !== null;
  // « Le road trip du samedi se fait en vélo Premium ou Prestige » : sur la
  // page Classique, sous le prix. Sur celle du Prestige : le groupe de dix
  // ne tient pas sur son seul vélo.
  const horsGamme = roadTripEnGroupe ? null : noteDepartsHorsGamme(gamme.code, enEtat.length);

  return (
    <>
      <DonneesStructurees
        donnees={filDAriane([
          { nom: "Nos vélos", chemin: "/velos" },
          { nom: `Vélos ${gamme.nom}`, chemin: `/reserver/${gamme.code.toLowerCase()}` },
        ])}
      />

      <Section fond="noir" className="pb-16 pt-32 sm:pb-20 sm:pt-40">
        <nav aria-label="Fil d'ariane" className="etiquette flex items-center gap-2 opacity-75">
          <Link href="/velos" className="lien-souligne cible-elargie">
            Nos vélos
          </Link>
          <span aria-hidden="true">/</span>
          <span>{gamme.nom}</span>
        </nav>

        <div className="mt-8 grid gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            {lePlusPris && <Pastille ton="neutre">Le plus pris</Pastille>}
            <TitreSection as="h1" taille="lg" className={lePlusPris ? "mt-4" : ""}>
              Vélos {gamme.nom}
            </TitreSection>
            <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-craie/80">{gamme.pourQui}</p>

            <p className="mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[0.95rem] text-craie/70">
              {/* Le prix à l'heure, tant que la location libre se réserve en ligne. */}
              {locationLibre && (
                <>
                  <strong className="font-display text-[1.6rem] font-extrabold tabular-nums text-orange-signal">
                    {formatXof(prixHeure)}
                  </strong>
                  l&apos;heure
                </>
              )}
              {/* Le road trip du samedi, pour le Premium et le Prestige : le
                  Classique n'a pas de sortie encadrée en ligne. */}
              {sortie && (
                <>
                  {locationLibre && (
                    <span aria-hidden="true" className="hidden px-1 opacity-40 sm:inline">
                      •
                    </span>
                  )}
                  {/* Un bloc à part, qui passe entier à la ligne : la phrase
                      s'y replie sans déborder d'un téléphone. */}
                  <span className="min-w-0">
                    {sortie.nomDansLaPhrase} {sortie.avantPrix}{" "}
                    <strong className="whitespace-nowrap font-semibold tabular-nums text-craie">
                      {formatXof(sortie.prixMinimum)}
                    </strong>{" "}
                    par personne{sortie.groupeMin > 1 && `, en groupe de ${sortie.groupeMin} au moins`}
                  </span>
                </>
              )}
            </p>
            {horsGamme && <p className="mt-2 max-w-xl text-[0.88rem] text-craie/60">{horsGamme}</p>}
            {/* Sur téléphone et tablette, l'encart de réservation vient après toute la
                présentation : ce raccourci y mène dès le premier écran. */}
            {enEtat.length > 0 && reservable && (
              <a href="#reserver" className={classesBouton("primaire", "md", "mt-6 w-full sm:w-auto lg:hidden")}>
                {locationLibre ? "Choisir mon jour" : "Choisir mon départ"}
              </a>
            )}

            <p className="mt-8 max-w-xl text-[0.98rem] leading-relaxed text-craie/75">{gamme.description}</p>

            <div className="mt-8 max-w-xl rounded-[var(--radius-carte)] border border-craie/15 bg-noir-releve p-5">
              <p className="text-[0.9rem] font-semibold">
                {reservable
                  ? "Vous réservez une gamme, pas un vélo précis"
                  : "Des vélos préparés avant chaque départ"}
              </p>
              <p className="mt-2 text-[0.88rem] leading-relaxed text-craie/70">
                {!reservable
                  ? `Chaque vélo ${gamme.nom}`
                  : nombre > 1
                    ? `Nous vous attribuons des vélos ${gamme.nom} libres sur votre créneau, un par personne, parmi les ${nombre} de la gamme. Chacun`
                    : `La gamme ${gamme.nom} compte un seul vélo\u00a0: il vous est réservé s'il est libre sur votre créneau. Il`}{" "}
                est réglé à votre taille au départ, et un coordinateur vérifie freins et pression
                avant que vous partiez.
              </p>
            </div>

            <p className="mt-8 text-[0.88rem] text-craie/70">
              Une autre gamme&nbsp;?{" "}
              {autres.map((autre, index) => (
                <span key={autre.code}>
                  {index > 0 && " ou "}
                  <Link
                    href={`/reserver/${autre.code.toLowerCase()}`}
                    className="lien-souligne cible-elargie font-semibold text-craie"
                  >
                    {autre.nom}
                  </Link>
                </span>
              ))}
            </p>
          </div>

          {/* Sous 1024 px, l'encart passe sous la présentation : bridé, il ne s'étire
              plus sur toute la largeur d'une tablette. */}
          <div id="reserver" className="max-w-xl scroll-mt-24 lg:col-span-5 lg:max-w-none">
            <div className="lg:sticky lg:top-24">
              {/* L'encart lit les paramètres de l'URL (?debut=), ce qui n'est
                  possible dans une page prérendue qu'à l'intérieur d'une
                  frontière Suspense : le reste de la page part du cache. */}
              <Suspense fallback={<SqueletteReservation />}>
                <WidgetReservation
                  gamme={gamme.code}
                  velosEnEtat={enEtat.length}
                  creneaux={departs.creneaux}
                  complets={departs.complets}
                  joursPleins={calendrier.pleins}
                  joursEntames={calendrier.entames}
                  aucunVelo={enEtat.length === 0}
                  roadTripEnGroupe={roadTripEnGroupe}
                  locationLibre={locationLibre}
                  prixHeure={prixHeure}
                />
              </Suspense>
            </div>
          </div>
        </div>
      </Section>

      {nombre > 0 && (
        <Section fond="craie" className="py-16 sm:py-20">
          <TitreSection>{nombre > 1 ? `Les vélos ${gamme.nom}` : `Le vélo ${gamme.nom}`}</TitreSection>
          {reservable && (
            <p className="mt-4 max-w-2xl text-[0.95rem] leading-relaxed text-gris-cadre">
              {nombre > 1
                ? "Vous roulerez sur l'un d'eux, selon ceux qui sont libres sur votre créneau."
                : "Exemplaire unique : c'est lui que vous roulerez."}
            </p>
          )}
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {deLaGamme.map((velo) => (
              <CarteVelo key={velo.id} velo={velo} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

/** Emplacement réservé pendant que l'encart de réservation s'installe. */
function SqueletteReservation() {
  return (
    <div
      aria-hidden="true"
      className="min-h-[26rem] animate-pulse rounded-[var(--radius-bloc)] border border-noir-piste/10 bg-white/60"
    />
  );
}
