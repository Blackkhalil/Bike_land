import {
  GAMMES,
  GRILLE_HORAIRE,
  HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
  PRIX_GBASHI_BIKE_XOF,
  PRIX_ROAD_TRIP_XOF,
  sortieEncadreeDe,
  type GammeVelo,
  type HorairesLocationLibre,
} from "@/data/offres";
import { formatXof } from "@/lib/format";
import type { EtatSortieOctobreRose } from "@/lib/ouverture";
import { IMAGE_PARTAGE } from "@/lib/seo";
import { site } from "@/lib/site";
import type { Itineraire, Velo } from "@/lib/types";

/**
 * Données structurées schema.org (JSON-LD), lues par Google pour
 * comprendre qui est Bike Land et ce que décrit chaque page. Rendues par
 * le composant DonneesStructurees.
 *
 * Deux règles :
 *  - rien qui ne soit sur le site : l'adresse précise et le point de
 *    départ restent réservés aux clients (src/lib/site.ts), seules la
 *    ville et le pays sont donnés ;
 *  - aucune note par vélo : un avis porte sur la sortie Bike Land, pas
 *    sur la machine, et le site a retiré les étoiles par vélo pour cela.
 */

const ID_ENTREPRISE = `${site.url}/#entreprise`;
const ID_SITE = `${site.url}/#site`;

/**
 * L'entreprise nommée en quelques mots, pour les pages autres que
 * l'accueil : Google ne relie pas un `@id` d'une page à l'autre, il lui
 * faut au moins le nom et l'adresse du site sur place.
 */
const REFERENCE_ENTREPRISE = { "@type": "LocalBusiness", "@id": ID_ENTREPRISE, name: site.nom, url: site.url };

/** Une adresse du site rendue complète, comme schema.org l'attend. */
export function adresseComplete(chemin: string): string {
  return /^https?:\/\//.test(chemin) ? chemin : `${site.url}${chemin}`;
}

/** Location à l'heure : l'offre est une mise à disposition, pas une vente. */
const LOCATION = "http://purl.org/goodrelations/v1#LeaseOut";

/** La grille de la location libre réglée dans l'administration, ou `null` quand elle est fermée en ligne. */
type GrilleAffichee = Record<GammeVelo, readonly { heures: number; prixXof: number }[]> | null;

/** Du plus petit au plus grand prix affiché sur le site, en FCFA. */
function fourchetteDePrix(grille: GrilleAffichee = GRILLE_HORAIRE): string {
  const prix = [
    ...(grille ? Object.values(grille).flatMap((paliers) => paliers.map((palier) => palier.prixXof)) : []),
    ...Object.values(PRIX_ROAD_TRIP_XOF),
    ...Object.values(PRIX_GBASHI_BIKE_XOF),
  ];
  return `${formatXof(Math.min(...prix))} – ${formatXof(Math.max(...prix))}`;
}

/** L'entreprise, telle que Google peut l'afficher (fiche, logo, contacts). */
/**
 * Les horaires d'ouverture pour Google, tirés des réglages de la location
 * libre : du lundi au vendredi dès le premier départ de semaine, le samedi
 * et le dimanche dès celui du week-end, jusqu'au retour des vélos.
 */
function horairesOuverture(horaires: HorairesLocationLibre) {
  const heure = (h: number) => `${String(h).padStart(2, "0")}:00`;
  const fermeture = heure(horaires.retourAuPlusTard);
  const semaine = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const weekend = ["Saturday", "Sunday"];
  if (horaires.premierDepartSemaine === horaires.premierDepartWeekend) {
    return [{ "@type": "OpeningHoursSpecification", dayOfWeek: [...semaine, ...weekend], opens: heure(horaires.premierDepartSemaine), closes: fermeture }];
  }
  return [
    { "@type": "OpeningHoursSpecification", dayOfWeek: semaine, opens: heure(horaires.premierDepartSemaine), closes: fermeture },
    { "@type": "OpeningHoursSpecification", dayOfWeek: weekend, opens: heure(horaires.premierDepartWeekend), closes: fermeture },
  ];
}

export function entreprise(
  grille: GrilleAffichee = GRILLE_HORAIRE,
  horaires: HorairesLocationLibre = HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
) {
  return {
    "@type": "LocalBusiness",
    "@id": ID_ENTREPRISE,
    name: site.nom,
    description: site.description,
    url: site.url,
    logo: adresseComplete("/logo/bikeland-carre.svg"),
    image: adresseComplete(IMAGE_PARTAGE.url),
    telephone: site.telephone,
    email: site.email,
    address: {
      "@type": "PostalAddress",
      addressLocality: site.adresse.ville,
      addressCountry: "BJ",
    },
    areaServed: { "@type": "City", name: site.adresse.ville },
    priceRange: fourchetteDePrix(grille),
    currenciesAccepted: "XOF",
    paymentAccepted: "Mobile Money (MTN, Moov, Celtiis), espèces",
    openingHoursSpecification: horairesOuverture(horaires),
    // Les comptes du gérant ; le lien WhatsApp n'est pas un profil.
    sameAs: site.reseaux.filter((reseau) => reseau.nom !== "WhatsApp").map((reseau) => reseau.url),
  };
}

/** L'accueil : le site et l'entreprise qui l'édite. */
export function accueil(
  grille: GrilleAffichee = GRILLE_HORAIRE,
  horaires: HorairesLocationLibre = HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": ID_SITE,
        url: site.url,
        name: site.nom,
        inLanguage: "fr-BJ",
        publisher: { "@id": ID_ENTREPRISE },
      },
      entreprise(grille, horaires),
    ],
  };
}

/**
 * Le fil d'Ariane d'une page, que Google affiche à la place de l'adresse
 * dans ses résultats. L'accueil en est toujours le premier maillon.
 */
export function filDAriane(maillons: { nom: string; chemin: string }[]) {
  const etapes = [{ nom: "Accueil", chemin: "/" }, ...maillons];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: etapes.map((etape, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: etape.nom,
      item: etape.chemin === "/" ? site.url : adresseComplete(etape.chemin),
    })),
  };
}

/**
 * Un vélo du parc, proposé à la location : à l'heure (prix de la première
 * heure) et en road trip (prix par personne du jour le moins cher).
 */
export function veloALouer(velo: Velo, velosEnEtatDeLaGamme: number, grille: GrilleAffichee = GRILLE_HORAIRE) {
  const gamme = GAMMES.find((g) => g.code === velo.gamme);
  const sortie = sortieEncadreeDe(velo.gamme, velosEnEtatDeLaGamme);
  const url = adresseComplete(`/velos/${velo.slug}`);
  const disponible = velo.statut !== "MAINTENANCE" && velo.statut !== "RETIRE";
  // Le prix d'une heure de la gamme : seul lui se déclare à l'heure (HUR).
  const uneHeure = grille?.[velo.gamme].find((palier) => palier.heures === 1);
  const offre = (nom: string, prix: number, unite?: "HUR") => ({
    "@type": "Offer",
    name: nom,
    price: prix,
    priceCurrency: "XOF",
    businessFunction: LOCATION,
    availability: disponible ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    url,
    seller: REFERENCE_ENTREPRISE,
    ...(unite
      ? {
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: prix,
            priceCurrency: "XOF",
            unitCode: unite,
          },
        }
      : {}),
  });

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: velo.nom,
    description: velo.description || velo.accroche,
    category: gamme ? `Vélo ${gamme.nom}` : "Vélo",
    ...(velo.photo ? { image: adresseComplete(velo.photo) } : {}),
    url,
    offers: [
      // La location à l'heure, tant qu'elle se réserve en ligne, au prix réglé.
      ...(uneHeure ? [offre("Location à l'heure", uneHeure.prixXof, "HUR")] : []),
      // Le road trip du samedi, pour un vélo Premium ou Prestige : jamais
      // une offre que le vélo ne fait pas en ligne (Gbashi bike se commande
      // sur WhatsApp).
      ...(sortie
        ? [
            offre(
              sortie.nom === "Road trip" ? "Road trip encadré, par personne" : `${sortie.nom}, par personne`,
              sortie.prixMinimum,
            ),
          ]
        : []),
    ],
  };
}

/** Un circuit à vélo, encadré par Bike Land. */
export function circuit(itineraire: Itineraire) {
  return {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: itineraire.titre,
    description: itineraire.resume,
    url: adresseComplete(`/itineraires/${itineraire.slug}`),
    touristType: "Cyclisme",
    // La vraie sortie Bike Land : la photo du circuit est une illustration.
    image: adresseComplete(IMAGE_PARTAGE.url),
    provider: REFERENCE_ENTREPRISE,
    itinerary: {
      "@type": "ItemList",
      itemListElement: itineraire.etapes.map((etape, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: etape.titre,
      })),
    },
  };
}

/** « 2026-10-24 » et « 16:30 » deviennent une date ISO à l'heure du Bénin. */
function instantAuBenin(date: string, horaire: string): string {
  return `${date}T${horaire}:00+01:00`;
}

/**
 * Les sorties Octobre rose encore à venir, en événements que Google peut
 * afficher (date, lieu, prix). Une sortie passée n'en produit plus : la
 * page reste en ligne toute l'année sans annoncer de date écoulée.
 */
export function sortiesOctobreRose(etats: readonly EtatSortieOctobreRose[], maintenant: Date) {
  return etats
    .filter(({ sortie }) => new Date(instantAuBenin(sortie.date, sortie.depart)) > maintenant)
    .map(({ sortie, places, ouverteEnLigne }) => ({
      "@context": "https://schema.org",
      "@type": "Event",
      name: "Octobre rose à vélo avec Bike Land",
      description:
        "Une balade à vélo tout en rose, à Cotonou, pour rappeler qu'un dépistage à temps du cancer du sein peut sauver des vies.",
      startDate: instantAuBenin(sortie.date, sortie.depart),
      endDate: instantAuBenin(sortie.date, sortie.retour),
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: {
        "@type": "Place",
        name: site.adresse.ville,
        address: { "@type": "PostalAddress", addressLocality: site.adresse.ville, addressCountry: "BJ" },
      },
      image: adresseComplete(IMAGE_PARTAGE.url),
      organizer: REFERENCE_ENTREPRISE,
      offers: {
        "@type": "Offer",
        price: sortie.prixXof,
        priceCurrency: "XOF",
        // Complète ou fermée au tableau de bord : plus de place à vendre.
        availability:
          ouverteEnLigne && places > 0 ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
        url: adresseComplete("/octobre-rose"),
      },
    }));
}
