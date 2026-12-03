import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { BoutonLien } from "@/components/Bouton";
import { EnSaisonOctobreRose } from "@/components/EnSaisonOctobreRose";
import { GalerieAffiches } from "@/components/GalerieAffiches";
import { SelonInscriptionsOctobreRose } from "@/components/SelonInscriptionsOctobreRose";
import { LienChoixProduit } from "@/components/LienChoixProduit";
import { Pastille, Section, TitreSection } from "@/components/ui";
import { AFFICHES_GBASHI, AFFICHES_PADEL, AFFICHES_ROAD_TRIP } from "@/data/affiches";
import { itineraireOctobreRose, itineraires } from "@/data/contenus";
import { formatHoraire, OCTOBRE_ROSE, texteOffertOctobreRose } from "@/data/octobre-rose";
import {
  delaiPadelEnClair,
  jourOuverturePadel,
  joursPadelReservables,
  padelBikeOuvert,
  quandPadel,
} from "@/data/padel-bike";
import { formatDureeHeures, REGLAGES_PAR_DEFAUT } from "@/data/reglages";
import { lireReglages } from "@/lib/reglages";
import {
  CRENEAUX_ROAD_TRIP,
  creneauxDisponibles,
  departsComplets,
  dureesEnClair,
  formatHeure,
  GAMMES,
  gammesDuDepart,
  locationLibreEnLigne,
  OFFRES,
  prixMinimumLocation,
  PRIX_GBASHI_BIKE_XOF,
  PRIX_MINIMUM_GBASHI_BIKE_XOF,
  PRIX_MINIMUM_ROAD_TRIP_XOF,
  PERSONNES_MIN_ROAD_TRIP,
  PRIX_ROAD_TRIP_XOF,
  roadTripPossible,
  velosEnEtatDe,
} from "@/data/offres";
import {
  CRENEAU_ROAD_TRIP,
  CRENEAU_ROAD_TRIP_DIMANCHE,
  inscriptionsOctobreRoseOuvertes,
  jourDeLaSortie,
  jourOctobreRose,
  MESSAGES_WHATSAPP,
  octobreRoseEnCours,
  placesRestantes,
  tarifOctobreRose,
} from "@/data/produits";
import { depot } from "@/lib/db";
import { formatDateAvecJour, formatXof } from "@/lib/format";
import { etatsSortiesOctobreRose, lireOuverture, padelBikeOuvertEnLigne } from "@/lib/ouverture";
import { lienWhatsApp, site } from "@/lib/site";
import { DonneesStructurees } from "@/components/DonneesStructurees";
import { BoutonChatGroupe } from "@/components/offres-groupe/BoutonChatGroupe";
import type { ReglagesOffres } from "@/data/reglages-offres";
import { formatMontant, formatPourcentage, heureEnClair } from "@/lib/offres";
import { dureeEnClair, joursEnClair, NOMS_JOURS } from "@/lib/offres/calendrier";
import { offresGroupeEnVente } from "@/lib/offres-groupe/vitrine";
import { filDAriane } from "@/lib/donnees-structurees";
import { metadonneesPage } from "@/lib/seo";

/** Le prix de Padel bike du moment, réglé dans l'administration. */
export async function generateMetadata(): Promise<Metadata> {
  const [reglagesLus, ouverture] = await Promise.all([lireReglages().catch(() => REGLAGES_PAR_DEFAUT), lireOuverture()]);
  const padel = reglagesLus.padel;
  // L'heure de vélo la moins chère, d'après la grille réglée.
  const PRIX_HEURE_MINIMUM = prixMinimumLocation(reglagesLus.locationLibre.grille);
  const groupe = await offresGroupeEnVente(ouverture);
  // La location à l'heure n'est annoncée que tant qu'elle se réserve en ligne.
  const location = locationLibreEnLigne(ouverture);
  // Offres de groupe ouvertes (décision 1) : le road trip en groupe et Gbashi
  // Bike sur réservation remplacent le road trip par gamme et la commande.
  const description = groupe
    ? `Road trip en groupe le week-end, Bike for All et Gbashi Bike sur réservation, Padel bike à ${formatXof(padel.prixXof)}` +
      (location ? `, location à l'heure dès ${formatXof(PRIX_HEURE_MINIMUM)} à Cotonou.` : " à Cotonou.")
    : `Road trip le week-end dès ${formatXof(PRIX_MINIMUM_ROAD_TRIP_XOF)}, ` +
      (location ? `location à l'heure dès ${formatXof(PRIX_HEURE_MINIMUM)}, ` : "") +
      `Padel bike à ${formatXof(padel.prixXof)} à Cotonou. ` +
      `Sur commande : Gbashi bike dès ${formatXof(PRIX_MINIMUM_GBASHI_BIKE_XOF)}.`;
  return metadonneesPage({
    titre: location ? "Road trip, Padel bike, Gbashi bike et location" : "Road trip, Padel bike et Gbashi bike",
    description,
    chemin: "/produits",
  });
}

/**
 * Régénérée au plus une fois par minute, à la demande, comme les fiches
 * vélo : la page lit les départs ouverts dans le tableau de bord, et la
 * saison d'Octobre rose à l'heure du Bénin. Un changement d'ouverture la
 * rafraîchit aussitôt. Une copie plus ancienne peut encore être servie
 * ou préchargée : la saison est donc relue dans le navigateur
 * (EnSaisonOctobreRose).
 */
export const revalidate = 60;

const majuscule = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);

/** L'heure de départ d'un créneau encadré, telle que fixée dans les offres. */
function heureDuCreneau(code: string): string {
  const creneau = CRENEAUX_ROAD_TRIP.find((c) => c.code === code) ?? CRENEAUX_ROAD_TRIP[0];
  return formatHeure(creneau.heureDebut);
}

/** La mention d'un départ plein, fermé par l'exploitant dans le tableau de bord. */
function SoldOut({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block rounded-[var(--radius-bouton)] bg-craie px-2 py-0.5 align-middle text-[0.75rem] font-semibold uppercase tracking-[0.08em] text-noir-piste ${className}`}
    >
      Sold out
    </span>
  );
}

/**
 * Les repères de départ d'une sortie du week-end : le prochain départ, et
 * s'il est « Sold out », la prochaine date encore ouverte.
 */
function ReperesDepart({
  complet,
  ouvert,
  terme = "Prochain départ",
}: {
  complet?: { date: string };
  ouvert?: { date: string };
  /** « Prochain samedi », « Prochain dimanche » : un repère par jour de départ. */
  terme?: string;
}) {
  if (complet) {
    return (
      <>
        <Repere terme={terme}>
          {majuscule(formatDateAvecJour(complet.date))} <SoldOut className="ml-1" />
        </Repere>
        {ouvert && <Repere terme="Places disponibles">{majuscule(formatDateAvecJour(ouvert.date))}</Repere>}
      </>
    );
  }
  return (
    <Repere terme={terme}>
      {ouvert ? majuscule(formatDateAvecJour(ouvert.date)) : "Pas ouvert en ligne en ce moment"}
    </Repere>
  );
}

/**
 * Une ligne de repères : le terme, puis la valeur, alignée à gauche. Sur
 * téléphone, la valeur passe sous son terme ; dès 768 px, les deux forment
 * une grille. Alignées à droite dans une colonne étroite, les conditions et
 * les prix couraient sur cinq lignes.
 */
function Repere({ terme, children }: { terme: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-current/15 py-3.5 first:border-t md:grid md:grid-cols-[7rem_1fr] md:items-baseline md:gap-x-4">
      <dt className="shrink-0 text-[0.85rem]">{terme}</dt>
      <dd className="text-left text-[0.95rem] font-semibold">{children}</dd>
    </div>
  );
}

/**
 * Le numéro WhatsApp de l'équipe, en clair, pour un produit sur commande :
 * on peut l'enregistrer ou le recopier. Le toucher ouvre la discussion,
 * message déjà écrit, comme le bouton.
 */
function NumeroWhatsApp({ message }: { message: string }) {
  return (
    <a
      href={lienWhatsApp(message)}
      target="_blank"
      rel="noreferrer noopener"
      className="lien-souligne cible-elargie whitespace-nowrap tabular-nums after:-inset-y-[13px]"
    >
      {site.whatsapp[1].numero}
    </a>
  );
}

/**
 * La photo d'un produit, en grand bloc arrondi. Les photos de sortie
 * remplissent leur cadre ; la photo d'atelier d'un vélo, sur fond blanc,
 * y tient entière.
 */
function PhotoProduit({
  src,
  alt,
  format = "aspect-[4/3] lg:aspect-[4/5]",
  cadrage = "object-center",
  entiere = false,
  className = "",
}: {
  src: string;
  alt: string;
  format?: string;
  cadrage?: string;
  entiere?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-[var(--radius-bloc)] ${
        entiere ? "bg-white" : "bg-noir-releve"
      } ${format} ${className}`}
    >
      <Image
        src={src}
        alt={alt}
        fill
        sizes="(min-width: 1280px) 600px, (min-width: 1024px) 50vw, 100vw"
        className={entiere ? "object-contain p-6 sm:p-10" : `object-cover ${cadrage}`}
      />
    </div>
  );
}

/** « 2 cocos et 2 bouteilles d'eau » : ce qui est offert à chacun, d'après les réglages des offres. */
function offertsParPersonne(cocos: number, eaux: number): string {
  const morceaux = [
    ...(cocos > 0 ? [`${cocos} coco${cocos > 1 ? "s" : ""}`] : []),
    ...(eaux > 0 ? [`${eaux} bouteille${eaux > 1 ? "s" : ""} d'eau`] : []),
  ];
  return morceaux.join(" et ");
}

/**
 * Le road trip en groupe (décision 1 du responsable), quand l'interrupteur
 * « Offres de groupe » est ouvert : il remplace le road trip par gamme.
 * Toute la gamme de vélos, le samedi ou le dimanche, aux chiffres des
 * réglages des offres ; il se réserve avec le chatbot.
 */
function RoadTripEnGroupe({ reglages }: { reglages: ReglagesOffres }) {
  const rt = reglages.roadTrip;
  const limite = reglages.dateLimiteWeekend;
  const offerts = offertsParPersonne(rt.cocosGrandsParPersonne, rt.eauxParPersonne);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Pastille ton="succes">Samedi et dimanche</Pastille>
        <Pastille ton="neutre">En groupe</Pastille>
      </div>
      <TitreSection className="mt-5">Road trip en groupe</TitreSection>
      <p className="mt-3 font-display text-[1.4rem] leading-tight">{rt.distanceKm} km ensemble, au rythme du groupe</p>
      <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-craie/75">
        Une balade sur la route des Pêches, avec un coordinateur qui ouvre la route, sur toute notre gamme de
        vélos&nbsp;: {rt.personnesMin} personnes au moins. Aucune caution n&apos;est demandée.
      </p>
      <dl className="mt-8 max-w-md">
        <Repere terme="Départ">
          {majuscule(joursEnClair(rt.jours))}, de {heureEnClair(rt.depart)} à {heureEnClair(rt.retour)}
        </Repere>
        <Repere terme="Groupe">{rt.personnesMin} personnes minimum</Repere>
        <Repere terme="Tarif">
          <span className="font-display text-[1.2rem] text-orange-signal">{formatMontant(rt.prixPersonneXof)}</span> par personne
          <span className="block text-[0.82rem] font-normal opacity-80">
            plus {formatMontant(reglages.paiement.fraisParPersonneXof)} de frais de paiement en ligne
          </span>
        </Repere>
        {rt.reduction > 0 && (
          <Repere terme="Réduction">{formatPourcentage(rt.reduction)} pour qui nous suit sur nos réseaux</Repere>
        )}
        <Repere terme="Vélos">Toute la gamme, un par personne</Repere>
        <Repere terme="Compris">Vélo, casque{offerts ? `, ${offerts} par personne` : ""}</Repere>
        <Repere terme="Réservation">
          En ligne, au plus tard le {NOMS_JOURS[limite.jour]} à {heureEnClair(limite.heure)} pour le week-end
        </Repere>
      </dl>
      <ul className="mt-6 max-w-md space-y-6 text-[0.88rem] text-craie/75">
        {itineraires.map((itineraire) => (
          <li key={itineraire.slug}>
            <Link href={`/itineraires/${itineraire.slug}`} className="lien-souligne cible-elargie font-semibold text-craie after:-inset-y-[14px]">
              {itineraire.titre}
            </Link>
            {` · ${itineraire.distanceKm} km · ${itineraire.duree.toLowerCase()}`}
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap gap-3">
        <BoutonChatGroupe offre="road-trip-groupe" variante="primaire" taille="lg">
          Réserver le road trip en groupe
        </BoutonChatGroupe>
        <BoutonLien href="/itineraires" variante="contour" taille="lg" className="text-craie">
          Voir les circuits
        </BoutonLien>
      </div>
      <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-craie/75">
        Notre assistant vous demande votre groupe et votre jour, calcule le prix et vous fait payer en Mobile
        Money, sans quitter la page.
      </p>
    </div>
  );
}

/**
 * Bike for All, quand l'interrupteur « Offres de groupe » est ouvert : la
 * carte du cahier des charges (étape 2), aux chiffres des réglages des
 * offres. Le groupe donne son budget ou sa durée ; il se réserve avec le
 * chatbot, sur tous les créneaux libres.
 */
function BikeForAll({ reglages }: { reglages: ReglagesOffres }) {
  const bfa = reglages.bikeForAll;
  const limite = reglages.dateLimiteWeekend;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Pastille ton="succes">Tous les jours</Pastille>
        <Pastille ton="neutre">En groupe</Pastille>
      </div>
      <TitreSection className="mt-5">Bike for All</TitreSection>
      <p className="mt-3 font-display text-[1.4rem] leading-tight">Votre budget, votre temps de vélo</p>
      <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-gris-cadre">
        Donnez le budget du groupe&nbsp;: notre assistant calcule le temps de vélo et le coco qu&apos;il permet. Ou
        choisissez la durée, il vous donne le prix. Sur tous les créneaux libres, avec toute notre gamme de
        vélos.
      </p>
      <dl className="mt-8 max-w-md">
        <Repere terme="Quand">
          Tous les jours, départs de {heureEnClair(bfa.premierDepart)} à {heureEnClair(bfa.dernierDepart)}, retour à{" "}
          {heureEnClair(bfa.retourAuPlusTard)} au plus tard
        </Repere>
        <Repere terme="Groupe">{bfa.personnesMin} personnes minimum</Repere>
        <Repere terme="Tarif">
          <span className="font-display text-[1.2rem] text-orange-sourd">dès {formatMontant(bfa.budgetMinXof)}</span>{" "}
          pour le groupe
          <span className="block text-[0.82rem] font-normal opacity-80">
            {formatMontant(bfa.tarifHeurePersonneXof)} de l&apos;heure par personne, plus{" "}
            {formatMontant(reglages.paiement.fraisParPersonneXof)} de frais de paiement en ligne par personne
          </span>
        </Repere>
        <Repere terme="Compris">Vélo, casque, et un coco par personne selon le budget</Repere>
        <Repere terme="Options">
          Gâteaux ({formatMontant(reglages.consommables.gateauPrixXof)} pièce), accompagnateur Bike Land
        </Repere>
        <Repere terme="Réservation">
          En ligne, au moins {dureeEnClair(reglages.delaiMinimumMinutes)} avant le départ&nbsp;; pour le week-end, au plus
          tard le {NOMS_JOURS[limite.jour]} à {heureEnClair(limite.heure)}
        </Repere>
      </dl>
      <div className="mt-8">
        <BoutonChatGroupe offre="bike-for-all" variante="primaire" taille="lg">
          Réserver Bike for All
        </BoutonChatGroupe>
        <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-gris-cadre">
          Notre assistant vous demande votre groupe, votre jour et votre budget, calcule le prix et vous fait
          payer en Mobile Money, sans quitter la page.
        </p>
      </div>
    </div>
  );
}

/**
 * Gbashi Bike sur réservation (décision 1), quand l'interrupteur « Offres
 * de groupe » est ouvert : il repasse en ligne le dimanche, avec le chatbot,
 * à la place de la commande sur WhatsApp. La carte du cahier des charges :
 * « Uniquement sur réservation : minimum 5 personnes, réservation au plus
 * tard le vendredi à 19 h », aux chiffres des réglages.
 */
function GbashiSurReservation({ reglages }: { reglages: ReglagesOffres }) {
  const gb = reglages.gbashi;
  const limite = reglages.dateLimiteWeekend;
  const offerts = offertsParPersonne(gb.cocosGrandsParPersonne, gb.eauxParPersonne);
  const prixDepart = Math.min(...GAMMES.map((gamme) => gb.prixXof[gamme.code]));
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Pastille ton="neutre">Sur réservation</Pastille>
      </div>
      <TitreSection className="mt-5">Gbashi bike</TitreSection>
      <p className="mt-3 font-display text-[1.4rem] leading-tight">Le road trip version sport</p>
      <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-craie">
        On roule ensemble jusqu&apos;au bord de mer, un coordinateur en tête. À l&apos;arrivée, séance de muscu
        encadrée par nos coachs. Puis eau et coco frais pour tout le monde, et retour en groupe.
      </p>
      <dl className="mt-8 max-w-md">
        <Repere terme="Quand">
          {majuscule(joursEnClair(gb.jours))}, de {heureEnClair(gb.depart)} à {heureEnClair(gb.retour)}
        </Repere>
        <Repere terme="Réservation">
          Uniquement sur réservation&nbsp;: minimum {gb.personnesMin} personnes, réservation au plus tard le{" "}
          {NOMS_JOURS[limite.jour]} à {heureEnClair(limite.heure)}
        </Repere>
        <Repere terme="Tarif">
          <span className="font-display text-[1.2rem]">dès {formatMontant(prixDepart)}</span> par personne
          <span className="block text-[0.82rem] font-normal opacity-90">
            {GAMMES.map((gamme, index) => (
              <Fragment key={gamme.code}>
                {index > 0 && " · "}
                <span className="whitespace-nowrap">
                  {gamme.nom} {formatMontant(gb.prixXof[gamme.code])}
                </span>
              </Fragment>
            ))}
            , plus {formatMontant(reglages.paiement.fraisParPersonneXof)} de frais de paiement en ligne
          </span>
        </Repere>
        <Repere terme="Compris">Vélo, casque{offerts ? `, ${offerts}` : ""} et la séance encadrée</Repere>
        <Repere terme="À prévoir">Une tenue de sport, et quinze minutes d&apos;avance</Repere>
        <Repere terme="WhatsApp">
          <NumeroWhatsApp message={MESSAGES_WHATSAPP.gbashiBike} />
        </Repere>
      </dl>
      <div className="mt-8">
        <BoutonChatGroupe offre="gbashi-groupe" variante="clair" taille="lg">
          Réserver Gbashi Bike
        </BoutonChatGroupe>
        <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-craie">
          Choisissez votre dimanche et vos vélos avec notre assistant&nbsp;: il calcule le prix, vous payez en
          Mobile Money.
        </p>
      </div>
    </div>
  );
}

/**
 * Nos produits : les façons de rouler, côte à côte (voir src/data/produits.ts).
 *
 * Le road trip se réserve en ligne tant que son départ est ouvert dans le
 * tableau de bord. Fermé, son prochain départ reste affiché, « Sold out »,
 * avec la date suivante encore ouverte s'il y en a une ; sinon son bouton
 * passe à WhatsApp plutôt que de mener à un départ introuvable. Padel bike
 * se réserve sur sa propre page (/padel-bike), Gbashi bike se commande sur
 * WhatsApp : bouton et numéro en clair.
 * Octobre rose ne paraît qu'en octobre, en tête de page.
 */
export default async function PageProduits() {
  const [ouverture, parc, reglages] = await Promise.all([lireOuverture(), depot.listerVelos(), lireReglages()]);
  const padel = reglages.padel;
  // Les offres de groupe, quand l'interrupteur est ouvert (décision 1) : le
  // road trip en groupe remplace le road trip par gamme, Gbashi Bike passe
  // sur réservation, les deux avec le chatbot. Coupé : la page d'avant.
  const groupe = await offresGroupeEnVente(ouverture);
  // La location libre en ligne, fermée depuis le tableau de bord : sa section
  // et son lien disparaissent de la page, le comptoir la vend toujours.
  const locationEnLigne = locationLibreEnLigne(ouverture);
  // Le road trip du week-end se fait en groupe de dix au moins, un vélo par
  // personne, tous de la gamme choisie : seules les gammes qui ont ce prix
  // et assez de vélos en état le proposent (le Premium ; le Prestige n'a
  // qu'un vélo).
  const gammesDuGroupe = GAMMES.filter(
    (gamme) => PRIX_ROAD_TRIP_XOF[gamme.code] !== undefined && velosEnEtatDe(gamme.code, parc) >= PERSONNES_MIN_ROAD_TRIP,
  );
  const maintenant = new Date();
  const departs = creneauxDisponibles(maintenant, ouverture);
  // Le road trip part le samedi et le dimanche matin : un repère par jour.
  const samedi = departs.find((depart) => depart.code === CRENEAU_ROAD_TRIP);
  const dimanche = departs.find((depart) => depart.code === CRENEAU_ROAD_TRIP_DIMANCHE);
  // Un départ fermé dans le tableau de bord reste affiché, « Sold out ».
  const complets = departsComplets(maintenant, ouverture);
  const samediComplet = complets.find((depart) => depart.code === CRENEAU_ROAD_TRIP);
  const dimancheComplet = complets.find((depart) => depart.code === CRENEAU_ROAD_TRIP_DIMANCHE);
  // Le premier départ ouvert du week-end, où mènent les boutons.
  const prochainDepart = [samedi, dimanche]
    .filter((depart) => depart !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const avecOctobreRose = octobreRoseEnCours(maintenant);
  // Padel bike se réserve en ligne à partir du 20 novembre 2026, sur sa page.
  const padelLance = padelBikeOuvert(padel, maintenant);
  // Réservable en ligne pour de vrai : ouvert, pas fermé depuis le tableau de
  // bord, et au moins un jour programmé qui se réserve encore.
  const padelReservable =
    padelLance && padelBikeOuvertEnLigne(ouverture) && joursPadelReservables(padel, maintenant).length > 0;
  // Octobre rose se réserve sur sa propre page. Ici, on dit seulement s'il
  // reste des places, jour par jour : quand plus aucun jour à venir n'en a,
  // complets ou fermés depuis le tableau de bord, la carte affiche « Sold
  // out » et renvoie vers WhatsApp. Les sorties partagent leurs horaires :
  // la première les dit pour toutes.
  const sortie = OCTOBRE_ROSE.sorties[0] ?? null;
  const joursRose = avecOctobreRose
    ? (await etatsSortiesOctobreRose(maintenant, ouverture)).filter((etat) => !etat.partie)
    : [];
  // Des sorties fixées, payantes, s'inscrivent en ligne. Les heures
  // limites, elles, se relisent dans le navigateur
  // (SelonInscriptionsOctobreRose) : la page peut dater d'avant.
  const roseEnLigne = OCTOBRE_ROSE.sorties.some((sortieRose) => sortieRose.prixXof > 0);
  const roseComplete = joursRose.every((etat) => !etat.inscriptionsOuvertes || etat.complete || etat.places === 0);
  const roseOuverteAuServeur = inscriptionsOctobreRoseOuvertes(maintenant);
  const circuitRose = itineraireOctobreRose();

  const roadTrip = OFFRES.find((offre) => offre.code === "road-trip");
  const locationLibre = OFFRES.find((offre) => offre.code === "location-libre");
  // La location libre réglée dans l'administration : heures, caution, grille.
  const libre = reglages.locationLibre;
  const forfait = libre.grille.CLASSIQUE[libre.grille.CLASSIQUE.length - 1];
  const durees = dureesEnClair(Object.values(libre.grille).flat());

  const sommaire = [
    { id: "padel-bike", nom: "Padel bike" },
    { id: "gbashi-bike", nom: "Gbashi bike" },
    ...(groupe ? [{ id: "bike-for-all", nom: "Bike for All" }] : []),
    { id: "road-trip", nom: groupe ? "Road trip en groupe" : "Road trip" },
    ...(locationEnLigne ? [{ id: "location-libre", nom: "Location libre" }] : []),
  ];
  const classeAncre =
    "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-bouton)] border border-craie/25 px-4 text-[0.85rem] font-semibold text-craie transition-colors hover:border-craie/60";

  // Tout ce qui touche à Octobre rose est envoyé à chaque fois, et passe
  // par EnSaisonOctobreRose : une copie en cache de la veille de la
  // bascule est corrigée dans le navigateur, dans un sens comme dans l'autre.
  return (
    <>
      <DonneesStructurees donnees={filDAriane([{ nom: "Nos produits", chemin: "/produits" }])} />
      <Section fond="noir" className="pb-14 pt-32 sm:pt-40">
        <TitreSection as="h1" taille="lg" className="max-w-4xl">
          Une seule route,
          <br />
          plusieurs envies
        </TitreSection>
        <p className="mt-6 max-w-2xl text-[1.02rem] leading-relaxed text-craie/70">
          {groupe ? (
            <>
              À vélo jusqu&apos;au padel, en groupe tous les jours ou le week-end, en version sport le
              dimanche{locationEnLigne ? ", ou en solo à l'heure" : ""}&nbsp;: tout part de la route des
              Pêches, à Fidjrossè.
            </>
          ) : (
            <>
              À vélo jusqu&apos;au padel, en groupe le week-end, en version sport sur commande
              {locationEnLigne ? ", ou en solo à l'heure" : ""}&nbsp;: tout part de la route des Pêches, à
              Fidjrossè.
            </>
          )}
          <EnSaisonOctobreRose enSaisonAuServeur={avecOctobreRose}>
            {" Et ce mois-ci, des sorties aux couleurs d'Octobre rose."}
          </EnSaisonOctobreRose>
        </p>
        <nav aria-label="Nos produits" className="mt-10 flex flex-wrap gap-2">
          <EnSaisonOctobreRose enSaisonAuServeur={avecOctobreRose}>
            <a href="#octobre-rose" className={classeAncre}>
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-rose-octobre" />
              Octobre rose
            </a>
          </EnSaisonOctobreRose>
          {sommaire.map((produit) => (
            <a key={produit.id} href={`#${produit.id}`} className={classeAncre}>
              {produit.nom}
            </a>
          ))}
        </nav>
        {groupe && (
          <div className="mt-10 max-w-2xl rounded-[var(--radius-carte)] border border-craie/15 bg-noir-releve p-5 sm:p-6">
            <p className="font-display text-[1.3rem] leading-tight">Vous venez en groupe&nbsp;?</p>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-craie/75">
              Bike for All, Road trip en groupe ou Gbashi Bike&nbsp;: notre assistant calcule votre prix en
              quelques questions, vous propose d&apos;autres choix si c&apos;est trop juste, et vous réservez
              avec lui, paiement Mobile Money compris.
            </p>
            <BoutonChatGroupe variante="primaire" taille="lg" className="mt-5">
              Réserver en groupe avec notre assistant
            </BoutonChatGroupe>
          </div>
        )}
      </Section>

      {/* ------------------------------------------------ Octobre rose */}
      <EnSaisonOctobreRose enSaisonAuServeur={avecOctobreRose}>
        <Section id="octobre-rose" fond="rose" className="scroll-mt-[72px] py-20 sm:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <PhotoProduit
              src="/images/produits/octobre-rose.jpg"
              alt="Deux cyclistes roulent côte à côte en souriant, sur la route des Pêches"
              cadrage="object-[50%_30%]"
              className="lg:order-last"
            />
            <div>
              <div className="flex flex-wrap gap-2">
                <Pastille ton="sombre">En octobre seulement</Pastille>
                {roseEnLigne && (
                  <SelonInscriptionsOctobreRose
                    ouvertesAuServeur={roseOuverteAuServeur}
                    ouvertes={roseComplete ? <Pastille ton="neutre">Sold out</Pastille> : null}
                    closes={<Pastille ton="neutre">Inscriptions closes</Pastille>}
                  />
                )}
              </div>
              <TitreSection className="mt-5">Octobre rose</TitreSection>
              <p className="mt-3 font-display text-[1.4rem] leading-tight">Roulez en rose avec nous</p>
              <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed">
                Des sorties à vélo aux couleurs d&apos;Octobre rose, le mois de sensibilisation au
                cancer du sein. Bike Land soutient la cause&nbsp;: un prix forfaitaire, le même pour
                tous nos vélos. On roule ensemble, tous en rose.
              </p>
              <dl className="mt-8 max-w-md">
                {sortie ? (
                  <>
                    <Repere terme="Quand">{jourOctobreRose()}</Repere>
                    <Repere terme="Rassemblement">
                      {formatHoraire(sortie.rassemblement)}, départ {formatHoraire(sortie.depart)}
                    </Repere>
                    <Repere terme="Retour">Vers {formatHoraire(sortie.retour)}</Repere>
                    <Repere terme="Dress code">{sortie.tenue}</Repere>
                    {circuitRose && (
                      <Repere terme="Itinéraire">
                        {circuitRose.region}, {circuitRose.distanceKm} km
                      </Repere>
                    )}
                    <Repere terme="Tarif">{tarifOctobreRose()}, tous&nbsp;vélos</Repere>
                    <Repere terme="Compris">Vélo et casque</Repere>
                    <Repere terme="Offert à chacun">{texteOffertOctobreRose()}</Repere>
                  </>
                ) : (
                  <>
                    <Repere terme="Quand">Date annoncée très bientôt</Repere>
                    <Repere terme="Inscription">Sur WhatsApp</Repere>
                  </>
                )}
              </dl>
              <div className="mt-8">
                {roseEnLigne ? (
                  <SelonInscriptionsOctobreRose
                    ouvertesAuServeur={roseOuverteAuServeur}
                    ouvertes={
                      roseComplete ? (
                        <>
                        <BoutonLien
                          href={lienWhatsApp(MESSAGES_WHATSAPP.octobreRose)}
                          target="_blank"
                          rel="noreferrer noopener"
                          variante="sombre"
                          taille="lg"
                        >
                          Écrire sur WhatsApp
                        </BoutonLien>
                        <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed">
                          Les places en ligne sont parties&nbsp;: écrivez-nous, si une place se libère, nous vous la gardons.
                        </p>
                      </>
                      ) : (
                        <>
                          <BoutonLien href="/octobre-rose#inscription" variante="sombre" taille="lg">
                            Je réserve ma place
                          </BoutonLien>
                          <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed">
                            Pas de vélo à choisir&nbsp;: choisissez votre jour, dites combien vous êtes
                            et payez par Mobile Money.
                          </p>
                          <ul className="mt-2 max-w-md space-y-0.5 text-[0.85rem]">
                            {joursRose.map((etat) => (
                              <li key={etat.sortie.date}>
                                <span className="font-semibold">{jourDeLaSortie(etat.sortie)}</span>&nbsp;:{" "}
                                {etat.inscriptionsOuvertes && !etat.complete && etat.places > 0
                                  ? placesRestantes(etat.places)
                                  : "plus de place en ligne."}
                              </li>
                            ))}
                          </ul>
                        </>
                      )
                    }
                    closes={
                      <>
                        <BoutonLien
                          href={lienWhatsApp(MESSAGES_WHATSAPP.octobreRose)}
                          target="_blank"
                          rel="noreferrer noopener"
                          variante="sombre"
                          taille="lg"
                        >
                          Écrire sur WhatsApp
                        </BoutonLien>
                        <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed">
                          Les inscriptions en ligne sont closes&nbsp;: il reste peut-être un vélo, écrivez-nous avant le rassemblement.
                        </p>
                      </>
                    }
                  />
                ) : (
                  <>
                        <BoutonLien
                          href={lienWhatsApp(MESSAGES_WHATSAPP.octobreRose)}
                          target="_blank"
                          rel="noreferrer noopener"
                          variante="sombre"
                          taille="lg"
                        >
                          Je veux participer
                        </BoutonLien>
                        <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed">
                          Écrivez-nous sur WhatsApp&nbsp;: nous vous envoyons la date dès qu&apos;elle est fixée.
                        </p>
                      </>
                )}
              </div>
            </div>
          </div>
        </Section>
      </EnSaisonOctobreRose>

      {/* -------------------------------------------------- Padel bike */}
      {/* Le nouveau produit, en tête : il se réserve sur sa propre page,
          en ligne à partir du 20 novembre. */}
      <Section id="padel-bike" fond="craie" className="scroll-mt-[72px] py-20 sm:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="min-w-0 lg:order-last">
            <GalerieAffiches
              affiches={AFFICHES_PADEL}
              titre="Les vidéos de Padel bike"
              nom={{ singulier: "vidéo", pluriel: "vidéos" }}
            />
          </div>
          <div>
            <div className="flex flex-wrap gap-2">
              <Pastille ton="succes">Nouveau</Pastille>
              {!padelLance && <Pastille ton="neutre">En ligne dès le {jourOuverturePadel(padel)}</Pastille>}
            </div>
            <TitreSection className="mt-5">Padel bike</TitreSection>
            <p className="mt-3 font-display text-[1.4rem] leading-tight">
              Le vélo pour y aller, le padel pour jouer
            </p>
            <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-gris-cadre">
              Le concept est simple&nbsp;: on démarre à vélo pour s&apos;échauffer, tous ensemble et
              dans la bonne humeur, jusqu&apos;au terrain de padel. Sur place,{" "}
              {formatDureeHeures(padel.dureePadelHeures)} de padel entre amis.
            </p>
            <dl className="mt-8 max-w-md">
              <Repere terme="Quand">
                {quandPadel(padel, maintenant)}
              </Repere>
              <Repere terme="Programme">
                À vélo, puis {formatDureeHeures(padel.dureePadelHeures)} de padel
              </Repere>
              <Repere terme="Tarif">
                <span className="font-display text-[1.2rem] text-orange-sourd">
                  {formatXof(padel.prixXof)}
                </span>{" "}
                par personne
              </Repere>
              <Repere terme="Réservation">
                {padelReservable
                  ? `En ligne, ${delaiPadelEnClair(padel)}`
                  : padelLance
                    ? "Dates bientôt annoncées"
                    : `En ligne dès le ${jourOuverturePadel(padel)}`}
              </Repere>
              <Repere terme="WhatsApp">
                <NumeroWhatsApp message={MESSAGES_WHATSAPP.padelBike} />
              </Repere>
            </dl>
            <div className="mt-8">
              <BoutonLien href="/padel-bike" variante="primaire" taille="lg">
                {padelReservable ? "Réserver Padel bike" : "Découvrir Padel bike"}
              </BoutonLien>
              <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-gris-cadre">
                {padelReservable
                  ? "Choisissez votre jour et le nombre de personnes, et payez en Mobile Money\u00a0: un vélo est attribué à chacun."
                  : padelLance
                    ? "Les prochaines dates arrivent bientôt. Écrivez-nous sur WhatsApp\u00a0: nous vous disons quand part la prochaine sortie."
                    : `Réservation en ligne sur sa page dès le ${jourOuverturePadel(padel)}. D'ici là, écrivez-nous sur WhatsApp\u00a0: nous organisons la sortie.`}
              </p>
            </div>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------- Gbashi bike */}
      {/* Sur commande depuis novembre 2026 : plus de réservation en ligne,
          le numéro WhatsApp en clair à côté du bouton. */}
      <Section id="gbashi-bike" fond="lagune" className="scroll-mt-[72px] py-20 sm:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <GalerieAffiches affiches={AFFICHES_GBASHI} titre="Les affiches de Gbashi bike" />
          {groupe ? (
            <GbashiSurReservation reglages={groupe.reglages} />
          ) : (
          <div>
            <div className="flex flex-wrap gap-2">
              <Pastille ton="neutre">Sur commande</Pastille>
            </div>
            <TitreSection className="mt-5">Gbashi bike</TitreSection>
            <p className="mt-3 font-display text-[1.4rem] leading-tight">Le road trip version sport</p>
            <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-craie">
              On roule ensemble jusqu&apos;à la plage, un coordinateur en tête. À l&apos;arrivée,
              place au sport&nbsp;: des exercices et des poids, comme à la salle, mais devant la plage.
              Puis eau et coco frais pour tout le monde, et retour en groupe.
            </p>
            <dl className="mt-8 max-w-md">
              {/* Plus de départ fixe le dimanche (le road trip y part) : le
                  jour se convient à la commande. */}
              <Repere terme="Quand">Le jour qui vous arrange, en groupe</Repere>
              <Repere terme="Réservation">Sur commande, sur WhatsApp</Repere>
              <Repere terme="Tarif">
                <span className="font-display text-[1.2rem]">dès {formatXof(PRIX_MINIMUM_GBASHI_BIKE_XOF)}</span>{" "}
                par personne
                <span className="block text-[0.82rem] font-normal opacity-90">
                  {/* Chaque gamme reste avec son prix, en bout de ligne aussi. */}
                  {GAMMES.map((gamme, index) => (
                    <Fragment key={gamme.code}>
                      {index > 0 && " · "}
                      <span className="whitespace-nowrap">
                        {gamme.nom} {formatXof(PRIX_GBASHI_BIKE_XOF[gamme.code])}
                      </span>
                    </Fragment>
                  ))}
                </span>
              </Repere>
              <Repere terme="Compris">Vélo, casque, antivol, kit, eau et coco frais</Repere>
              <Repere terme="À prévoir">Une tenue de sport, et quinze minutes d&apos;avance</Repere>
              <Repere terme="WhatsApp">
                <NumeroWhatsApp message={MESSAGES_WHATSAPP.gbashiBike} />
              </Repere>
            </dl>
            <div className="mt-8">
              <BoutonLien
                href={lienWhatsApp(MESSAGES_WHATSAPP.gbashiBike)}
                target="_blank"
                rel="noreferrer noopener"
                variante="clair"
                taille="lg"
              >
                Commander sur WhatsApp
              </BoutonLien>
              <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-craie">
                Gbashi bike ne se réserve plus en ligne&nbsp;: dites-nous le jour choisi et le
                nombre de personnes, nous organisons la sortie. Le prix dépend de la gamme.
              </p>
            </div>
          </div>
          )}
        </div>
      </Section>

      {/* ------------------------------------------------- Bike for All */}
      {groupe && (
        <Section id="bike-for-all" fond="craie" className="scroll-mt-[72px] py-20 sm:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <PhotoProduit
              src="/images/produits/road-trip.jpg"
              alt="Un groupe pose avec ses vélos sur la route des Pêches, au lever du jour"
              cadrage="object-[50%_60%]"
            />
            <BikeForAll reglages={groupe.reglages} />
          </div>
        </Section>
      )}

      {/* ---------------------------------------------------- Road trip */}
      <Section id="road-trip" fond="noir" className="scroll-mt-[72px] py-20 sm:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="min-w-0 lg:order-last">
            <GalerieAffiches affiches={AFFICHES_ROAD_TRIP} titre="Les affiches du road trip" />
          </div>
          {groupe ? (
            <RoadTripEnGroupe reglages={groupe.reglages} />
          ) : (
          <div>
            <div className="flex flex-wrap gap-2">
              <Pastille ton="succes">Samedi et dimanche</Pastille>
              {!prochainDepart && (samediComplet || dimancheComplet) && <Pastille ton="neutre">Sold out</Pastille>}
            </div>
            <TitreSection className="mt-5">Road trip</TitreSection>
            <p className="mt-3 font-display text-[1.4rem] leading-tight">{roadTrip?.accroche}</p>
            <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-craie/75">
              Un de nos deux circuits, roulé ensemble avec un coordinateur qui ouvre la route, au
              rythme du groupe&nbsp;: {PERSONNES_MIN_ROAD_TRIP} personnes au moins. Aucune caution
              n&apos;est demandée.
            </p>
            <dl className="mt-8 max-w-md">
              <Repere terme="Départ">Le samedi et le dimanche à {heureDuCreneau(CRENEAU_ROAD_TRIP)}, en groupe</Repere>
              <Repere terme="Groupe">{PERSONNES_MIN_ROAD_TRIP} personnes minimum</Repere>
              <ReperesDepart terme="Prochain samedi" complet={samediComplet} ouvert={samedi} />
              <ReperesDepart terme="Prochain dimanche" complet={dimancheComplet} ouvert={dimanche} />
              <Repere terme="Tarif">
                <span className="font-display text-[1.2rem] text-orange-signal">
                  dès {formatXof(PRIX_MINIMUM_ROAD_TRIP_XOF)}
                </span>{" "}
                par personne
              </Repere>
              {/* Le week-end se roule en Premium ou Prestige, un vélo par
                  personne : seules les gammes qui ont assez de vélos pour un
                  groupe sont nommées. Le Classique a la location libre. */}
              <Repere terme="Vélos">
                {gammesDuGroupe.length > 0
                  ? gammesDuGroupe.map((gamme) => gamme.nom).join(" ou ")
                  : gammesDuDepart(CRENEAU_ROAD_TRIP)}
                , un par personne
              </Repere>
              <Repere terme="Compris">Vélo, casque, antivol, kit, eau et coco frais</Repere>
            </dl>
            <ul className="mt-6 max-w-md space-y-6 text-[0.88rem] text-craie/75">
              {itineraires.map((itineraire) => (
                <li key={itineraire.slug}>
                  <Link
                    href={`/itineraires/${itineraire.slug}`}
                    className="lien-souligne cible-elargie font-semibold text-craie after:-inset-y-[14px]"
                  >
                    {itineraire.titre}
                  </Link>
                  {` · ${itineraire.distanceKm} km · ${itineraire.duree.toLowerCase()}`}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              {prochainDepart && gammesDuGroupe.some((gamme) => roadTripPossible(gamme.code, prochainDepart.date)) ? (
                // Un bouton par gamme qui peut emmener un groupe ce week-end,
                // plutôt que les trois gammes.
                gammesDuGroupe.filter((gamme) => roadTripPossible(gamme.code, prochainDepart.date)).map((gamme, index) => (
                  <LienChoixProduit
                    key={gamme.code}
                    href={`/reserver/${gamme.code.toLowerCase()}`}
                    choix={prochainDepart.code}
                    variante={index === 0 ? "primaire" : "contour"}
                    taille="lg"
                    className={index === 0 ? undefined : "text-craie"}
                  >
                    Road trip en {gamme.nom}
                  </LienChoixProduit>
                ))
              ) : (
                <BoutonLien
                  href={lienWhatsApp(MESSAGES_WHATSAPP.roadTrip)}
                  target="_blank"
                  rel="noreferrer noopener"
                  variante="primaire"
                  taille="lg"
                >
                  Écrire sur WhatsApp
                </BoutonLien>
              )}
              <BoutonLien href="/itineraires" variante="contour" taille="lg" className="text-craie">
                Voir les circuits
              </BoutonLien>
            </div>
            {!prochainDepart && (
              <p className="mt-3 max-w-md text-[0.85rem] leading-relaxed text-craie/75">
                {samediComplet || dimancheComplet
                  ? "Le prochain week-end est sold out : écrivez-nous pour les suivants."
                  : "Le road trip ne se réserve pas en ligne en ce moment : écrivez-nous."}
              </p>
            )}
          </div>
          )}
        </div>
      </Section>

      {/* ----------------------------------------------- Location libre */}
      {/* Fermée en ligne depuis le tableau de bord : la section disparaît. */}
      {locationEnLigne && (
      <Section id="location-libre" fond="craie" className="scroll-mt-[72px] py-20 sm:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          {/* Un vélo Premium du parc, la gamme la plus prise (choix de
              l'exploitant, novembre 2026) : le Muddyfox, tiré de sa fiche. */}
          <PhotoProduit
            src="/images/produits/location-libre-premium.jpg"
            alt="Le Muddyfox noir et bleu, VTT tout-suspendu de la gamme Premium du parc Bike Land"
            format="aspect-[4/3]"
            entiere
          />
          <div>
            <Pastille ton="neutre">À l&apos;heure</Pastille>
            <TitreSection className="mt-5">Location libre</TitreSection>
            <p className="mt-3 font-display text-[1.4rem] leading-tight">{locationLibre?.accroche}</p>
            <p className="mt-5 max-w-md text-[0.98rem] leading-relaxed text-gris-cadre">
              Vous prenez le vélo et vous roulez où vous voulez, à votre rythme, {durees}. Départs
              de {formatHeure(libre.premierDepartSemaine)} à {formatHeure(libre.dernierDepart)} en
              semaine, dès {formatHeure(libre.premierDepartWeekend)} le samedi et le dimanche, quand
              aucune sortie en groupe n&apos;est réservée à cette heure-là. Le vélo revient à
              l&apos;atelier à {formatHeure(libre.retourAuPlusTard)} au plus tard.
            </p>
            <dl className="mt-8 max-w-md">
              <Repere terme="Tarif">
                <span className="font-display text-[1.2rem] text-orange-sourd">
                  dès {formatXof(prixMinimumLocation(libre.grille))}
                </span>{" "}
                l&apos;heure
              </Repere>
              {/* Une seule durée : son prix est déjà dit juste au-dessus. */}
              {forfait && forfait.heures > 1 && (
                <Repere terme={`Forfait ${forfait.heures}\u00a0h`}>dès {formatXof(forfait.prixXof)}</Repere>
              )}
              <Repere terme="Au départ">Pièce d&apos;identité (CIP) et engagement signé</Repere>
              <Repere terme="Caution">
                {libre.cautionXof > 0 ? `${formatXof(libre.cautionXof)}, rendue au retour` : "Aucune"}
              </Repere>
            </dl>
            <div className="mt-8">
              <LienChoixProduit href="/velos" choix="location-libre" variante="primaire" taille="lg">
                Choisir ma gamme
              </LienChoixProduit>
            </div>
          </div>
        </div>
      </Section>
      )}

      <Section fond="noir-releve" className="py-20">
        <div className="mx-auto max-w-2xl text-center">
          <TitreSection>Une question avant de choisir&nbsp;?</TitreSection>
          <p className="mt-5 text-[0.98rem] leading-relaxed text-craie/70">
            Le choix du vélo, une sortie en groupe, un horaire&nbsp;: écrivez-nous ou appelez,
            quelqu&apos;un vous répond.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <BoutonLien
              href={lienWhatsApp(MESSAGES_WHATSAPP.question)}
              target="_blank"
              rel="noreferrer noopener"
              variante="clair"
            >
              Écrire sur WhatsApp
            </BoutonLien>
            <BoutonLien
              href={`tel:${site.telephoneLien}`}
              variante="contour"
              className="border-craie/30 text-craie hover:bg-craie/10"
            >
              Appeler le {site.telephone.replace(/ /g, "\u00a0")}
            </BoutonLien>
          </div>
          {groupe ? (
            <p className="mt-10 text-[0.8rem] leading-relaxed text-craie/60">
              Tarifs de la réservation en ligne&nbsp;: le montant exact à régler s&apos;affiche avant le
              paiement. Padel bike se réserve sur sa page&nbsp;; Bike for All, le road trip en groupe et
              Gbashi Bike, avec notre assistant, en bas à droite de l&apos;écran.
            </p>
          ) : (
            <p className="mt-10 text-[0.8rem] leading-relaxed text-craie/60">
              Tarifs de la réservation en ligne&nbsp;: le montant exact à régler s&apos;affiche avant le
              paiement. Padel bike se réserve sur sa page&nbsp;; Gbashi bike se commande sur WhatsApp, au{" "}
              <span className="whitespace-nowrap">{site.whatsapp[1].numero}</span>.
            </p>
          )}
        </div>
      </Section>
    </>
  );
}
