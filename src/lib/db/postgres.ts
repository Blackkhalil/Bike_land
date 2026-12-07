/**
 * Implémentation PostgreSQL du dépôt, via Prisma (§6.1 du cahier des charges).
 *
 * Elle s'active dès que DATABASE_URL est défini. Le point délicat est la
 * création de réservation : deux clients peuvent cliquer « payer » à la
 * même seconde sur le même vélo. La vérification de disponibilité et
 * l'insertion sont donc faites dans une transaction en niveau
 * `Serializable`, seul niveau qui empêche le « write skew », deux
 * transactions qui lisent chacune « aucun conflit » avant d'écrire.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import { Prisma, PrismaClient } from "@prisma/client";
import type {
  BikeCategory,
  Bike as BikePrisma,
  Booking as BookingPrisma,
  BookingItem,
  BookingOffer,
  BookingOption,
  Customer,
  Payment,
} from "@prisma/client";
// Les preuves de réduction des offres de groupe (lot 5b).
import type { PreuveReduction as LignePreuve } from "@prisma/client";
import { LIMITE_PREUVES_MAX, limitePreuves, motifDecisionPreuve, PREFIXE_FICHIER_EN_BASE } from "./contrat";

import { aujourdhui, listerJours, nombreDeJours, versISO, type DateISO } from "../dates";
import {
  compterParGamme,
  detailsVenteModifiee,
  messageVelosModification,
  preparerModification,
  velosApresModification,
  type ResultatModificationVente,
  type VeloAttribuable,
} from "../modification-vente";
import {
  DUREE_ROAD_TRIP_HEURES,
  estOffreGroupe,
  estSurCommande,
  EXPIRATION_PANIER_MINUTES,
  motifSortieReservee,
  panierExpire,
  SORTIES_QUI_BLOQUENT_LA_LOCATION,
  SORTIES_SUR_COMMANDE,
  type GammeVelo,
  type SortieReservee,
} from "@/data/offres";
import { blocPadel, lireReglagesAvec } from "@/data/reglages";
import { lireReglagesOffresAvec } from "@/data/reglages-offres";
import {
  attribuerVelos,
  construireParcDuJour,
  heureDeMinutes,
  heuresCouvrantes,
  minutesDeLigne,
  remplacantsDesVelosRepris,
  seChevauchent,
  type ParcDuJourDe,
} from "../disponibilite";
import { penaliteRetardXof } from "../offres/retard";
import { calculerDevis } from "../tarification";
import {
  genererReference,
  genererToken,
  hacherToken,
  lireToken,
} from "../tokens";
import {
  commissionPour,
  normaliserCode,
  TAUX_REDUCTION_CLIENT,
  verifierCode,
  type CodeParrainage,
} from "../parrainage";
import type {
  AvisClient,
  Client,
  CodeOffre,
  DetailsOffreGroupe,
  EvenementJournal,
  IndisponibiliteVelo,
  MessageContact,
  Partenaire,
  PointDeRetrait,
  PreuveReduction,
  Remboursement,
  Reservation,
  StatutRemboursement,
  Velo,
  FormuleFermee,
  JourFerme,
} from "../types";
import {
  auteurAuJournal,
  CapaciteInsuffisanteError,
  ConflitDisponibiliteError,
  contactDeCaptureAEffacer,
  controlerDemandeGroupe,
  detailsReservationGroupe,
  detailsReservationGroupePayee,
  estDateISO,
  expirationDuPanier,
  creneauOctobreRoseDemande,
  creneauxDuVeloSeGenent,
  creneauxSeChevauchent,
  delaiAvantGroupeManque,
  departDuGroupe,
  HoraireIndisponibleError,
  journeeIndisponible,
  limiteJournal,
  margeDuDelai,
  memeRemboursement,
  MESSAGE_VELO_INDISPONIBLE,
  messagePlacesManquantes,
  messageVelosManquants,
  minutesDeLaSortie,
  montantsDeLaDemandeGroupe,
  ordreAttribution,
  memeClient,
  PreuveReductionInutilisableError,
  preuveClientAGarder,
  preuveClientDes,
  prixParLigne,
  raisonPreuveInutilisable,
  reductionDejaEue,
  refusRetard,
  reservationRetenue,
  reservationsToucheesParmi,
  RETARD_MAX_MINUTES,
  sortiePriseApresExpiration,
  velosDeLaGamme,
  velosLibresDeLaGamme,
  resteUneHeureLibre,
  TransactionDejaUtiliseeError,
  type CreneauDuVelo,
  type CreneauOccupe,
  type Depot,
  type DemandeReservation,
  type FiltreCatalogue,
  type IdentiteClient,
  type ParcDuJour,
  type ReservationRoadTripClient,
  type ResultatEffacementDemandes,
  type ResultatReservation,
  type ResultatRetard,
  type SortieDatee,
} from "./contrat";

/** L'offre telle que la base la range, et telle que le domaine la nomme. */
const OFFRE_EN_BASE: Record<CodeOffre, BookingOffer> = {
  "road-trip": "ROAD_TRIP",
  "location-libre": "LOCATION_LIBRE",
  "octobre-rose": "OCTOBRE_ROSE",
  "gbashi-bike": "GBASHI_BIKE",
  "padel-bike": "PADEL_BIKE",
  "bike-for-all": "BIKE_FOR_ALL",
  "road-trip-groupe": "ROAD_TRIP_GROUPE",
  "gbashi-groupe": "GBASHI_GROUPE",
};
const OFFRE_DU_DOMAINE: Record<BookingOffer, CodeOffre> = {
  ROAD_TRIP: "road-trip",
  LOCATION_LIBRE: "location-libre",
  OCTOBRE_ROSE: "octobre-rose",
  GBASHI_BIKE: "gbashi-bike",
  PADEL_BIKE: "padel-bike",
  BIKE_FOR_ALL: "bike-for-all",
  ROAD_TRIP_GROUPE: "road-trip-groupe",
  GBASHI_GROUPE: "gbashi-groupe",
};

/**
 * Marges des transactions interactives.
 *
 * Les valeurs par défaut de Prisma (2 s d'attente, 5 s d'exécution) sont
 * calibrées pour une base locale. Ici le pooler ferme les connexions
 * inactives, et la reconnexion consomme à elle seule ce budget.
 */
const DELAI_ATTENTE_MS = 10_000;
const DELAI_TRANSACTION_MS = 20_000;

// Un seul client Prisma par processus, y compris à travers les
// rechargements à chaud du serveur de développement.
const clePrisma = Symbol.for("bikeland.prisma");
type PorteurGlobal = typeof globalThis & { [clePrisma]?: PrismaClient };

function client(): PrismaClient {
  const porteur = globalThis as PorteurGlobal;
  porteur[clePrisma] ??= new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  return porteur[clePrisma];
}

/** Code d'erreur Prisma, quelle que soit la classe d'erreur levée. */
function codePrisma(erreur: unknown): string | null {
  if (erreur instanceof Prisma.PrismaClientKnownRequestError)
    return erreur.code;
  if (erreur instanceof Prisma.PrismaClientInitializationError)
    return erreur.errorCode ?? null;
  return null;
}

/**
 * Rejoue une opération quand la connexion à la base a lâché.
 *
 * Le pooler de Supabase ferme les connexions inactives. Quand cela tombe
 * pendant une transaction, Prisma lève `P2028`, « transaction not found,
 * obtained before disconnecting », et l'écriture échoue alors qu'aucune
 * règle métier n'a été enfreinte. Sans reprise, un client qui réserve
 * après une période calme reçoit une erreur et perd sa réservation.
 *
 * Seules les pannes de liaison sont rejouées. Un conflit de
 * disponibilité, lui, remonte immédiatement : il ne se résoudra pas en
 * réessayant, et masquer un refus derrière une nouvelle tentative
 * risquerait de réserver deux fois le même vélo.
 *
 * Les tentatives sont espacées un peu plus à chaque fois, le temps que la
 * connexion se rétablisse.
 */
/**
 * Marque qu'une reprise est déjà en cours sur la pile d'appels.
 *
 * Sans cela, une méthode qui appelle elle-même `avecRepriseConnexion`
 * se retrouverait rejouée deux fois : cinq essais internes dans chacun
 * des cinq essais externes, soit vingt-cinq tentatives et une vingtaine
 * de secondes d'attente avant de rendre la main. Le garde-fou laisse la
 * boucle la plus externe décider, les appels imbriqués se contentent
 * d'exécuter.
 */
const repriseEnCours = new AsyncLocalStorage<true>();

async function avecRepriseConnexion<T>(
  action: () => Promise<T>,
  essais = 5,
): Promise<T> {
  if (repriseEnCours.getStore()) return action();
  /**
   * Erreurs qu'un nouvel essai peut résoudre.
   *
   * Les P10xx et P2024 sont des pertes de connexion : le pooler ferme les
   * connexions inactives, et le premier appel après une accalmie tombe
   * dessus.
   *
   * **P2034** est d'une autre nature et mérite son mot : PostgreSQL a
   * sérialisé deux transactions concurrentes et en a annulé une. C'est le
   * comportement correct de la base, et le remède prévu est de rejouer.
   * Sans cela, deux clients qui réservent à la même seconde en présentant
   * le même code de parrainage verraient l'un des deux perdre sa réservation,
   * alors qu'il devait simplement l'obtenir au prix plein.
   *
   * Rejouer est sans danger : rien n'a été écrit, et la référence comme le
   * jeton sont calculés avant la transaction, donc inchangés.
   */
  const transitoires = new Set([
    "P1001",
    "P1002",
    "P1017",
    "P2024",
    "P2028",
    "P2034",
  ]);

  for (let tentative = 1; ; tentative += 1) {
    try {
      return await repriseEnCours.run(true, action);
    } catch (erreur) {
      const code = codePrisma(erreur);
      if (!code || !transitoires.has(code) || tentative >= essais) throw erreur;

      console.warn(
        code === "P2034"
          ? `[base] écriture concurrente (P2034), nouvelle tentative ${tentative + 1}/${essais}.`
          : `[base] connexion perdue (${code}), nouvelle tentative ${tentative + 1}/${essais}.`,
      );
      // Attente croissante : 300 ms, puis 600, 900, 1200. Un pic de
      // saturation dure le temps qu'une requête voisine libère sa
      // connexion, quelques centaines de millisecondes.
      await new Promise((resoudre) => setTimeout(resoudre, 300 * tentative));
    }
  }
}

/** Teintes du visuel généré, dérivées de la catégorie (aucune photo requise). */
const teintesParCategorie: Record<BikeCategory, [string, string]> = {
  VTT: ["#1c1b19", "#e0dcd3"],
  RANDONNEUR: ["#f25c05", "#e0dcd3"],
  GRAVEL: ["#1f6f5c", "#e0dcd3"],
  VAE: ["#f4762f", "#f2efe9"],
  VTC: ["#6b6b6b", "#f2efe9"],
  TANDEM: ["#f25c05", "#e0dcd3"],
};

type BikeAvecAvis = BikePrisma & {
  reviews?: { rating: number }[];
};

function versVelo(bike: BikeAvecAvis): Velo {
  const avis = bike.reviews ?? [];
  const note = avis.length
    ? avis.reduce((total, a) => total + a.rating, 0) / avis.length
    : 0;

  return {
    id: bike.id,
    slug: bike.slug,
    nom: bike.name,
    gamme: bike.tier,
    // La vidéo prime sur la photo quand elle existe : douze secondes de
    // tour complet valent mieux qu'un cliché fixe pour juger d'une machine.
    video: bike.videoUrl ?? undefined,
    categorie: bike.category,
    taille: bike.size,
    statut: bike.status,
    accroche: bike.shortPitch,
    description: bike.description,
    // Sans cette ligne, aucune photo ne remonte de la base : les vélos
    // s'affichaient avec leur illustration de repli alors que le fichier
    // existait bel et bien dans `public/`.
    photo: bike.heroImageUrl ?? undefined,
    poidsKg: bike.weightKg,
    vitesses: bike.gearCount,
    chargeMaxKg: bike.maxLoadKg,
    autonomieConseilleeKm: bike.suggestedRangeKm,
    autonomieAssistanceKm: bike.assistanceRangeKm ?? undefined,
    moteurWatts: bike.motorWatts ?? undefined,
    batterieWh: bike.batteryWh ?? undefined,
    equipementInclus: bike.includedEquipment,
    pointDeRetraitId: bike.pickupPointId ?? "",
    noteMoyenne: Number(note.toFixed(1)),
    nombreAvis: avis.length,
    teintes: teintesParCategorie[bike.category],
  };
}

type BookingComplet = BookingPrisma & {
  customer: Customer;
  items: (BookingItem & { bike: Pick<BikePrisma, "name" | "slug"> })[];
  options: BookingOption[];
  payments: Payment[];
  review?: { rating: number } | null;
  promoUsage?: {
    promoCode: string;
    discountXof: number;
    commissionXof: number;
  } | null;
};

function versReservation(booking: BookingComplet): Reservation {
  return {
    id: booking.id,
    reference: booking.reference,
    statut: booking.status,
    offre: OFFRE_DU_DOMAINE[booking.offer],
    nombrePersonnes: booking.peopleCount,
    dureeHeures: booking.durationHours ?? undefined,
    clientId: booking.customerId,
    // Le contact saisi pour cette réservation passe avant la fiche client.
    // Un téléphone vide (retiré en modifiant la vente) ne laisse pas la
    // fiche prêter le sien.
    client: {
      ...versClient(booking.customer),
      prenom: booking.contactFirstName ?? booking.customer.firstName,
      nom: booking.contactLastName ?? booking.customer.lastName,
      telephone: (booking.contactPhone ?? booking.customer.phone) || undefined,
    },
    pointDeRetraitId: booking.pickupPointId ?? "",
    dateDebut: versISO(booking.startDate),
    dateFin: versISO(booking.endDate),
    heureDebut: booking.startHour,
    heureFin: booking.endHour,
    ...(booking.startTime && booking.endTime ? { horaire: { depart: booking.startTime, retour: booking.endTime } } : {}),
    // Le créneau au quart d'heure d'une offre de groupe, tel qu'en
    // démonstration : les affichages de src/lib/format.ts en tirent
    // l'horaire (8 h - 8 h 45) quand aucun n'est noté.
    ...(booking.startMinute !== null && booking.endMinute !== null
      ? { minuteDebut: booking.startMinute, minuteFin: booking.endMinute }
      : {}),
    ...(booking.retardMinutes !== null
      ? {
          retard: {
            minutes: booking.retardMinutes,
            penaliteXof: booking.penaliteRetardXof ?? 0,
            saisiPar: booking.penaliteSaisiePar ?? undefined,
          },
        }
      : {}),
    ...(booking.offreDetails !== null && typeof booking.offreDetails === "object" && !Array.isArray(booking.offreDetails)
      ? { offreDetails: booking.offreDetails as DetailsOffreGroupe }
      : {}),
    jours: booking.days,
    lignes: booking.items.map((item) => ({
      veloId: item.bikeId,
      veloNom: item.bike.name,
      veloSlug: item.bike.slug,
      prixUnitaireXof: item.unitPriceXof,
      totalLigneXof: item.lineTotalXof,
    })),
    options: booking.options.map((option) => ({
      code: option.code,
      libelle: option.label,
      prixXof: option.priceXof,
      quantite: option.quantity,
    })),
    sousTotalXof: booking.subtotalXof,
    optionsXof: booking.optionsXof,
    remiseXof: booking.discountXof,
    cautionXof: booking.depositXof,
    totalXof: booking.totalXof,
    paiements: booking.payments.map((paiement) => ({
      id: paiement.id,
      fournisseur: paiement.provider,
      moyen: paiement.method,
      statut: paiement.status,
      montantXof: paiement.amountXof,
      referenceFournisseur: paiement.providerReference ?? undefined,
      estCaution: paiement.isDeposit,
      rembourseLe: paiement.refundedAt?.toISOString(),
      encaissePar: paiement.collectedBy ?? undefined,
      montantRenduXof: paiement.refundedXof ?? undefined,
      creeLe: paiement.createdAt.toISOString(),
    })),
    message: booking.notes ?? undefined,
    creeLe: booking.createdAt.toISOString(),
    confirmeLe: booking.confirmedAt?.toISOString(),
    annuleLe: booking.cancelledAt?.toISOString(),
    note: booking.review?.rating,
    // Le code de parrainage utilisé : lu pour l'affichage en admin, jamais
    // recalculer quoi que ce soit, le montant de la remise est figé sur
    // la réservation.
    codeParrainage: booking.promoUsage?.promoCode,
    commissionParrainageXof: booking.promoUsage?.commissionXof,
  };
}

function versClient(customer: Customer): Client {
  return {
    id: customer.id,
    email: customer.email,
    prenom: customer.firstName,
    nom: customer.lastName,
    telephone: customer.phone ?? undefined,
    creeLe: customer.createdAt.toISOString(),
  };
}

const inclusionReservation = {
  customer: true,
  items: { include: { bike: { select: { name: true, slug: true } } } },
  options: true,
  payments: true,
  review: { select: { rating: true } },
  promoUsage: {
    select: { promoCode: true, discountXof: true, commissionXof: true },
  },
} satisfies Prisma.BookingInclude;

/** Ce qu'il faut d'une réservation pour savoir à qui rendre l'argent. */
const inclusionRemboursement = {
  booking: {
    select: {
      reference: true,
      offer: true,
      contactFirstName: true,
      contactLastName: true,
      contactPhone: true,
      customer: { select: { firstName: true, lastName: true, email: true, phone: true } },
    },
  },
} satisfies Prisma.RemboursementInclude;

/**
 * Une reservation bloque le velo si elle est dans un statut bloquant ET
 * qu'elle n'est pas un panier abandonne : une reservation jamais payee
 * cesse de reserver le velo passe le delai d'expiration.
 */
function bookingBloquant(): Prisma.BookingWhereInput {
  const limite = new Date(Date.now() - EXPIRATION_PANIER_MINUTES * 60_000);
  return {
    OR: [
      { status: { in: ["CONFIRMEE", "EN_COURS", "TERMINEE"] } },
      { status: "EN_ATTENTE_PAIEMENT", createdAt: { gte: limite } },
    ],
  };
}

/**
 * Les sorties en groupe réservées ce jour-là qui prennent leurs heures à la
 * location libre en ligne, la règle de `sortieQuiBloque` écrite pour la
 * base : road trip, Road trip en groupe, Gbashi bike ou Gbashi Bike sur
 * réservation, confirmées, en cours, ou en attente d'un paiement qui n'a pas
 * expiré. `creeesApres` : seulement celles réservées après cet instant (le
 * paiement tardif d'une location libre, `sortiePriseApresExpiration`).
 */
function sortiesQuiBloquentEnBase(date: DateISO, creeesApres?: Date): Prisma.BookingWhereInput {
  return sortiesQuiBloquentEntre(date, date, creeesApres);
}

/** La même règle, entre deux jours compris : les sorties qui touchent l'un d'eux. */
function sortiesQuiBloquentEntre(debut: DateISO, fin: DateISO, creeesApres?: Date): Prisma.BookingWhereInput {
  const limite = new Date(Date.now() - EXPIRATION_PANIER_MINUTES * 60_000);
  return {
    offer: { in: SORTIES_QUI_BLOQUENT_LA_LOCATION.map((offre) => OFFRE_EN_BASE[offre]) },
    startDate: { lte: new Date(`${fin}T00:00:00Z`) },
    endDate: { gte: new Date(`${debut}T00:00:00Z`) },
    ...(creeesApres ? { createdAt: { gt: creeesApres } } : {}),
    OR: [
      { status: { in: ["CONFIRMEE", "EN_COURS"] } },
      { status: "EN_ATTENTE_PAIEMENT", createdAt: { gte: limite } },
    ],
  };
}

/** Ce qu'il faut lire d'une sortie réservée : sa formule et ses heures. */
const selectionSortie = {
  offer: true,
  startHour: true,
  endHour: true,
  startMinute: true,
  endMinute: true,
} satisfies Prisma.BookingSelect;

function versSortieReservee(ligne: Prisma.BookingGetPayload<{ select: typeof selectionSortie }>): SortieReservee {
  return {
    offre: OFFRE_DU_DOMAINE[ligne.offer],
    ...minutesDeLaSortie({
      heureDebut: ligne.startHour,
      heureFin: ligne.endHour,
      minuteDebut: ligne.startMinute,
      minuteFin: ligne.endMinute,
    }),
  };
}

/**
 * Une demande jamais payée (décision 27), la règle de `jamaisPayee`
 * (src/lib/reservations.ts) écrite pour la base : en attente de paiement ou
 * annulée, jamais confirmée, sans paiement réussi ni remboursé, sans
 * identifiant de paiement reçu (la référence provisoire « TX-… » de la
 * démonstration mise à part) et sans remboursement noté. Elle n'apparaît
 * nulle part dans l'administration, et la tâche quotidienne l'efface.
 */
function jamaisPayeeEnBase(): Prisma.BookingWhereInput {
  return {
    status: { in: ["EN_ATTENTE_PAIEMENT", "ANNULEE"] },
    confirmedAt: null,
    remboursements: { none: {} },
    payments: {
      none: {
        isDeposit: false,
        OR: [
          { status: { in: ["REUSSI", "REMBOURSE"] } },
          { AND: [{ providerReference: { not: null } }, { NOT: { providerReference: { startsWith: "TX-" } } }] },
        ],
      },
    },
  };
}

/** Une réservation que l'administration voit : payée un jour, même annulée ou remboursée depuis. */
function reservationVisible(): Prisma.BookingWhereInput {
  return { NOT: jamaisPayeeEnBase() };
}

/** Ce qu'il faut lire d'une ligne de réservation pour la comparer à un créneau, délai avant un groupe compris. */
const selectionLigneDuVelo = {
  bikeId: true,
  startDate: true,
  endDate: true,
  startHour: true,
  endHour: true,
  startMinute: true,
  endMinute: true,
  booking: { select: { offer: true, startTime: true } },
} satisfies Prisma.BookingItemSelect;

type LigneDuVelo = Prisma.BookingItemGetPayload<{ select: typeof selectionLigneDuVelo }>;

/** Une ligne de réservation lue en base, telle que la disponibilité la compare (`creneauxDuVeloSeGenent`). */
function versCreneauDuVelo(ligne: LigneDuVelo): CreneauDuVelo {
  return {
    debut: versISO(ligne.startDate),
    fin: versISO(ligne.endDate),
    heureDebut: ligne.startHour,
    heureFin: ligne.endHour,
    minuteDebut: ligne.startMinute,
    minuteFin: ligne.endMinute,
    departGroupe: departDuGroupe({
      offre: OFFRE_DU_DOMAINE[ligne.booking.offer],
      heureDebut: ligne.startHour,
      minuteDebut: ligne.startMinute,
      depart: ligne.booking.startTime,
    }),
  };
}

/** Le créneau d'une ligne pour le calendrier : ses jours, ses heures, et la minute du départ d'un groupe. */
function versCreneauOccupe(ligne: LigneDuVelo): CreneauOccupe {
  const { debut, fin, heureDebut, heureFin, departGroupe } = versCreneauDuVelo(ligne);
  return { debut, fin, heureDebut, heureFin, ...(departGroupe === null ? {} : { departGroupe }) };
}

/**
 * La minute où part la réservation qu'on veut écrire, pour le délai avant un
 * groupe : `null` pour une location libre, l'heure réglée pour Padel bike,
 * sinon son heure pleine de départ.
 */
function departDeLaDemande(offre: CodeOffre, heureDebut: number, reglages: { padel: { depart: string } }): number | null {
  return departDuGroupe({ offre, heureDebut, depart: offre === "padel-bike" ? reglages.padel.depart : null });
}

/** Le délai réglé entre le retour d'une location libre et le départ d'un groupe, en minutes. */
async function lireDelaiAvantGroupe(): Promise<number> {
  return (await lireReglagesAvec(lireParametre)).locationLibre.delaiAvantGroupeMinutes;
}

/**
 * Les vélos que les réservations qui bloquent empêchent de prendre pour ce
 * créneau.
 *
 * Les jours doivent se recouvrir **et** les heures aussi. Sans le second
 * contrôle, un client parti à 8 h immobiliserait le vélo jusqu'au soir
 * alors qu'il le rend à 11 h.
 *
 * Les bornes sont strictes : un retour à 11 h et un départ à 11 h ne se
 * gênent pas, le vélo étant rendu avant d'être repris. Sauf entre une
 * location libre et un groupe : le délai réglé doit séparer le retour de la
 * location et le départ du groupe (`creneauxDuVeloSeGenent`). La requête lit
 * donc une heure de plus de chaque côté quand il y a un délai, et le tri fin
 * se fait ici.
 *
 * `velos` : seulement parmi ces vélos. `sauf` : une réservation qu'on
 * modifie, qui ne se gêne pas elle-même.
 */
async function velosPrisSur(
  db: Prisma.TransactionClient,
  demande: CreneauDuVelo,
  delai: number,
  filtre: { velos?: string[]; sauf?: string } = {},
): Promise<Set<string>> {
  const marge = margeDuDelai(delai);
  const lignes = await db.bookingItem.findMany({
    where: {
      booking: bookingBloquant(),
      ...(filtre.velos ? { bikeId: { in: filtre.velos } } : {}),
      ...(filtre.sauf ? { bookingId: { not: filtre.sauf } } : {}),
      startDate: { lte: new Date(`${demande.fin}T00:00:00Z`) },
      endDate: { gte: new Date(`${demande.debut}T00:00:00Z`) },
      startHour: { lt: demande.heureFin + marge },
      endHour: { gt: demande.heureDebut - marge },
    },
    select: selectionLigneDuVelo,
  });
  return new Set(
    lignes.filter((ligne) => creneauxDuVeloSeGenent(demande, versCreneauDuVelo(ligne), delai)).map((ligne) => ligne.bikeId),
  );
}

/**
 * Les vélos déclarés indisponibles un jour de cette période, bornes
 * comprises : ils ne roulent pas ces jours-là, pour aucune offre
 * (IndisponibiliteVelo, déclarée dans l'administration).
 */
async function velosIndisponibles(db: Prisma.TransactionClient, debut: DateISO, fin: DateISO): Promise<Set<string>> {
  const lignes = await db.indisponibiliteVelo.findMany({
    where: { date: { gte: new Date(`${debut}T00:00:00Z`), lte: new Date(`${fin}T00:00:00Z`) } },
    select: { bikeId: true },
  });
  return new Set(lignes.map((ligne) => ligne.bikeId));
}

/** Un vélo du parc d'un jour tel que lu en base, avec son point de retrait, que la réservation reprend. */
type VeloDuParcEnBase = { id: string; nom: string; gamme: GammeVelo; statut: string; pickupPointId: string | null };

/**
 * Les réservations du Road trip en groupe, sans les annulées, réduites à ce
 * que regarde la règle « une réduction par client » (décision 25) : avec la
 * réduction des abonnés (`discountXof` > 0, la seule remise de cette offre)
 * ou au prix normal. Lue aussi dans la transaction qui consomme une preuve :
 * deux réservations simultanées du même client se voient l'une l'autre
 * (transaction sérialisable, rejouée par `avecRepriseConnexion`).
 */
async function lireReservationsRoadTripGroupe(
  db: Prisma.TransactionClient,
  filtre: { avecReduction: boolean; departDepuis?: DateISO },
): Promise<ReservationRoadTripClient[]> {
  const departDepuis = filtre.departDepuis && estDateISO(filtre.departDepuis) ? new Date(`${filtre.departDepuis}T00:00:00Z`) : null;
  const lignes = await db.booking.findMany({
    where: {
      offer: "ROAD_TRIP_GROUPE",
      status: { in: ["EN_ATTENTE_PAIEMENT", "CONFIRMEE", "EN_COURS", "TERMINEE"] },
      discountXof: filtre.avecReduction ? { gt: 0 } : 0,
      ...(departDepuis ? { startDate: { gte: departDepuis } } : {}),
    },
    select: {
      reference: true,
      status: true,
      createdAt: true,
      startDate: true,
      contactPhone: true,
      discountXof: true,
      // Le contact de la capture qui a donné la réduction y est gardé (décision 25).
      offreDetails: true,
      customer: { select: { email: true, phone: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return lignes.map((ligne) => {
    const preuveClient = preuveClientDes(ligne.offreDetails);
    return {
      reference: ligne.reference,
      statut: ligne.status,
      creeLe: ligne.createdAt.toISOString(),
      date: ligne.startDate.toISOString().slice(0, 10),
      email: ligne.customer.email,
      ...((ligne.contactPhone ?? ligne.customer.phone) ? { telephone: (ligne.contactPhone ?? ligne.customer.phone) as string } : {}),
      reductionXof: ligne.discountXof,
      ...(preuveClient ? { preuveClient } : {}),
    };
  });
}

/**
 * Le parc d'un jour (src/lib/disponibilite), lu avec ce client : la base, ou
 * la transaction qui va écrire. En isolation sérialisable, ce sont ces
 * lectures que la transaction protège d'une écriture concurrente. Une
 * lecture après l'autre : une transaction interactive n'a qu'une connexion.
 */
async function lireParcDuJour(
  db: Prisma.TransactionClient,
  date: DateISO,
  delaiApresLocation: number,
): Promise<ParcDuJourDe<VeloDuParcEnBase>> {
  const jour = new Date(`${date}T00:00:00Z`);
  const bikes = await db.bike.findMany({
    where: { status: { notIn: ["RETIRE", "MAINTENANCE"] } },
    select: { id: true, name: true, tier: true, status: true, pickupPointId: true },
  });
  const indisponibles = await velosIndisponibles(db, date, date);
  // Toutes les offres partagent les mêmes vélos : chaque réservation qui
  // bloque (payée, ou en attente de paiement depuis moins de 30 minutes) et
  // qui couvre ce jour, à la minute près quand elle en porte, sinon à l'heure.
  // Une location libre garde son vélo le délai réglé après son retour : le
  // parc sert aux sorties en groupe (`construireParcDuJour`).
  const lignes = await db.bookingItem.findMany({
    where: { booking: bookingBloquant(), startDate: { lte: jour }, endDate: { gte: jour } },
    select: {
      bikeId: true,
      startHour: true,
      endHour: true,
      startMinute: true,
      endMinute: true,
      booking: { select: { offer: true } },
    },
  });
  return construireParcDuJour(
    date,
    bikes.map((bike) => ({
      id: bike.id,
      nom: bike.name,
      gamme: bike.tier,
      statut: bike.status,
      pickupPointId: bike.pickupPointId,
    })),
    indisponibles,
    lignes.map((ligne) => ({
      veloId: ligne.bikeId,
      heureDebut: ligne.startHour,
      heureFin: ligne.endHour,
      minuteDebut: ligne.startMinute,
      minuteFin: ligne.endMinute,
      location: ligne.booking.offer === OFFRE_EN_BASE["location-libre"],
    })),
    delaiApresLocation,
  );
}

/**
 * Change le statut d'une reservation par sa reference.
 *
 * Une reservation annulee n'est jamais reactivee par un clic sur la
 * fiche du jour : le coordinateur constate un depart ou un retour, il
 * n'annule pas une annulation.
 *
 * La transition est conditionnelle et atomique : un depart ne part que
 * d'une reservation CONFIRMEE, un retour que d'une reservation EN_COURS.
 * Lue puis ecrite en deux temps, une annulation au comptoir glissee entre
 * les deux laissait une vente remboursee repartir EN_COURS. Le statut
 * renvoye est celui qui est en base : l'appelant voit si le geste a pris.
 */
async function changerStatutReservation(
  reference: string,
  statut: "EN_COURS" | "TERMINEE",
): Promise<Reservation | null> {
  const cible = reference.toUpperCase();
  await client().booking.updateMany({
    where: { reference: cible, status: statut === "EN_COURS" ? "CONFIRMEE" : "EN_COURS" },
    data: { status: statut },
  });
  const booking = await client().booking.findUnique({
    where: { reference: cible },
    include: inclusionReservation,
  });
  return booking ? versReservation(booking) : null;
}

/**
 * Une écriture commencée qui doit être défaite : levée dans la transaction,
 * elle l'annule toute entière, et l'appelant rend `resultat` tel quel.
 */
class EcritureAbandonnee extends Error {
  readonly resultat: ResultatModificationVente;
  constructor(resultat: ResultatModificationVente) {
    super("Écriture abandonnée.");
    this.name = "EcritureAbandonnee";
    this.resultat = resultat;
  }
}

const depotDirect: Depot = {
  async listerVelos(filtre?: FiltreCatalogue): Promise<Velo[]> {
    const where: Prisma.BikeWhereInput = filtre?.inclureRetires
      ? {}
      : { status: { not: "RETIRE" } };
    if (filtre?.pointDeRetraitId) where.pickupPointId = filtre.pointDeRetraitId;

    // Un vélo à l'atelier ne se propose pas, quelle que soit la date.
    if (filtre?.dateDebut && filtre?.dateFin && !filtre.inclureRetires) {
      where.status = { notIn: ["RETIRE", "MAINTENANCE"] };
    }

    const bikes = await client().bike.findMany({
      where,
      include: {
        reviews: { where: { isPublished: true }, select: { rating: true } },
      },
      orderBy: { name: "asc" },
    });

    if (!filtre?.dateDebut || !filtre?.dateFin) return bikes.map(versVelo);

    // Le filtre par date se termine en mémoire : depuis que la
    // disponibilité se compte à l'heure, « libre ce jour-là » veut dire
    // « il reste au moins une heure », ce qu'aucune clause SQL simple
    // n'exprime. Le parc tient sur une poignée de vélos : une requête
    // sur les lignes de la période suffit.
    const lignes = await client().bookingItem.findMany({
      where: {
        booking: bookingBloquant(),
        startDate: { lte: new Date(`${filtre.dateFin}T00:00:00Z`) },
        endDate: { gte: new Date(`${filtre.dateDebut}T00:00:00Z`) },
      },
      select: selectionLigneDuVelo,
    });

    const prisParVelo = new Map<string, CreneauOccupe[]>();
    for (const ligne of lignes) {
      const creneaux = prisParVelo.get(ligne.bikeId) ?? [];
      creneaux.push(versCreneauOccupe(ligne));
      prisParVelo.set(ligne.bikeId, creneaux);
    }
    // Un vélo déclaré indisponible un jour de la période a ce jour-là pris
    // en entier, comme en démonstration (`periodesIndisponibles`).
    const joursIndisponibles = await client().indisponibiliteVelo.findMany({
      where: {
        date: { gte: new Date(`${filtre.dateDebut}T00:00:00Z`), lte: new Date(`${filtre.dateFin}T00:00:00Z`) },
      },
      select: { bikeId: true, date: true },
    });
    for (const jour of joursIndisponibles) {
      prisParVelo.set(jour.bikeId, [...(prisParVelo.get(jour.bikeId) ?? []), journeeIndisponible(versISO(jour.date))]);
    }

    // Les heures de la location libre en ligne réglées dans l'administration :
    // le premier départ du jour (plus tôt le week-end), le dernier, le retour,
    // et le délai à laisser avant le départ d'un groupe.
    const { locationLibre: horaires } = await lireReglagesAvec(lireParametre);
    return bikes
      .filter((bike) => resteUneHeureLibre(prisParVelo.get(bike.id) ?? [], filtre.dateDebut!, filtre.dateFin!, horaires))
      .map(versVelo);
  },

  async trouverVeloParSlug(slug: string) {
    // Les lectures publiques passent aussi par la reprise : une connexion
    // fermée par le pooler faisait tomber la page en erreur 500 alors
    // qu'un simple nouvel essai suffit.
    const bike = await avecRepriseConnexion(() =>
      client().bike.findUnique({
        where: { slug },
        include: {
          reviews: { where: { isPublished: true }, select: { rating: true } },
        },
      }),
    );
    return bike ? versVelo(bike) : null;
  },

  async trouverVeloParId(id: string) {
    const bike = await avecRepriseConnexion(() =>
      client().bike.findUnique({
        where: { id },
        include: {
          reviews: { where: { isPublished: true }, select: { rating: true } },
        },
      }),
    );
    return bike ? versVelo(bike) : null;
  },

  async listerPointsDeRetrait(): Promise<PointDeRetrait[]> {
    const points = await avecRepriseConnexion(() =>
      client().pickupPoint.findMany({
        where: { isActive: true },
        orderBy: { city: "asc" },
      }),
    );
    return points.map((point) => ({
      id: point.id,
      nom: point.name,
      ville: point.city,
      adresse: point.address,
      horaires: point.openingHours ?? "",
      actif: point.isActive,
    }));
  },

  async periodesIndisponibles(veloId: string) {
    const [lignes, jours] = await avecRepriseConnexion(() =>
      Promise.all([
        client().bookingItem.findMany({
          where: { bikeId: veloId, booking: bookingBloquant() },
          select: selectionLigneDuVelo,
          orderBy: [{ startDate: "asc" }, { startHour: "asc" }],
        }),
        // Les jours où le vélo est déclaré indisponible : pris en entier.
        client().indisponibiliteVelo.findMany({ where: { bikeId: veloId }, select: { date: true } }),
      ]),
    );
    return [
      ...lignes.map(versCreneauOccupe),
      ...jours.map((jour) => journeeIndisponible(versISO(jour.date))),
    ].sort((a, b) => a.debut.localeCompare(b.debut) || a.heureDebut - b.heureDebut);
  },

  async estDisponible(
    veloId: string,
    debut: DateISO,
    fin: DateISO,
    heureDebut: number,
    heureFin: number,
    pour?: CodeOffre,
  ) {
    const bike = await client().bike.findUnique({
      where: { id: veloId },
      select: { status: true },
    });
    if (!bike || bike.status === "RETIRE" || bike.status === "MAINTENANCE")
      return false;

    // Déclaré indisponible un jour de la période : il ne roule pas ce jour-là.
    const indisponible = await client().indisponibiliteVelo.findFirst({
      where: {
        bikeId: veloId,
        date: { gte: new Date(`${debut}T00:00:00Z`), lte: new Date(`${fin}T00:00:00Z`) },
      },
      select: { id: true },
    });
    if (indisponible) return false;

    // La formule donnée, le délai entre une location libre et un groupe compte aussi.
    const reglages = pour ? await lireReglagesAvec(lireParametre) : null;
    const pris = await velosPrisSur(
      client(),
      {
        debut,
        fin,
        heureDebut,
        heureFin,
        departGroupe: pour && reglages ? departDeLaDemande(pour, heureDebut, reglages) : null,
      },
      reglages?.locationLibre.delaiAvantGroupeMinutes ?? 0,
      { velos: [veloId] },
    );
    return !pris.has(veloId);
  },

  async velosLibres(date: DateISO, heureDebut: number, heureFin: number, pour?: CodeOffre) {
    // La formule donnée, le délai entre une location libre et un groupe compte aussi.
    const reglages = pour ? await lireReglagesAvec(lireParametre) : null;
    const demande: CreneauDuVelo = {
      debut: date,
      fin: date,
      heureDebut,
      heureFin,
      departGroupe: pour && reglages ? departDeLaDemande(pour, heureDebut, reglages) : null,
    };
    const [bikes, occupes, indisponibles] = await avecRepriseConnexion(() =>
      Promise.all([
        client().bike.findMany({
          where: { status: { notIn: ["RETIRE", "MAINTENANCE"] } },
          include: { reviews: { where: { isPublished: true }, select: { rating: true } } },
        }),
        velosPrisSur(client(), demande, reglages?.locationLibre.delaiAvantGroupeMinutes ?? 0),
        // Les vélos déclarés indisponibles ce jour-là ne sont libres à aucune heure.
        velosIndisponibles(client(), date, date),
      ]),
    );
    return ordreAttribution(
      bikes.filter((bike) => !occupes.has(bike.id) && !indisponibles.has(bike.id)).map(versVelo),
    );
  },

  async creerReservation(
    demande: DemandeReservation,
  ): Promise<ResultatReservation> {
    // Octobre rose ne se réserve pas sur un vélo choisi : les vélos sont
    // attribués plus bas, dans la transaction, un par participant, parmi
    // ceux libres sur la sortie du jour demandé.
    const octobreRose = demande.offre === "octobre-rose";
    // Padel bike, sur commande, comme Octobre rose : des vélos attribués
    // d'office, toutes gammes confondues, un par participant.
    const attribueDOffice = octobreRose || demande.offre === "padel-bike";
    const creneauSortie = octobreRose ? creneauOctobreRoseDemande(demande) : null;
    // Les réglages des produits, lus ici même : le prix et les heures d'une
    // sortie réglée dans l'administration (Padel bike) ne viennent jamais
    // de l'appelant. Padel bike part à l'heure réglée, quelle que soit
    // celle demandée, et ses vélos sont pris de l'heure pleine du départ à
    // celle qui suit le retour.
    const reglages = await lireReglagesAvec(lireParametre);
    const sortiePadel = demande.offre === "padel-bike" ? reglages.padel : null;
    const heureDebut = sortiePadel ? blocPadel(sortiePadel).heureDebut : demande.heureDebut;
    const bike =
      attribueDOffice || !demande.veloId
        ? null
        : await client().bike.findUnique({ where: { id: demande.veloId } });
    if (!attribueDOffice && demande.veloId && !bike) throw new Error("Vélo introuvable.");
    // La gamme qui fixe le prix : celle du vélo précis s'il y en a un (le
    // comptoir), lue en base et jamais chez l'appelant ; sinon celle que le
    // client a choisie sur le site, dont les vélos lui sont attribués plus
    // bas. Octobre rose n'en a pas : le jour de sa sortie fixe son prix.
    const gamme = attribueDOffice ? undefined : (bike?.tier ?? demande.gamme);
    if (!attribueDOffice && !gamme) throw new Error("Gamme manquante.");

    // Une vente au comptoir ne se règle qu'en espèces : sans ce contrôle,
    // une réservation pourrait naître payée par un Mobile Money qui n'a
    // jamais eu lieu.
    const encaissement = demande.encaissement;
    if (encaissement && demande.moyenPaiement !== "ESPECES") {
      throw new Error("Une vente encaissée au comptoir se règle en espèces.");
    }

    // Devis sans remise d'abord : c'est sur son total que le code de parrainage
    // s'applique, et c'est lui qu'on compare au montant plafond.
    const devisBrut = calculerDevis({
      offre: demande.offre,
      // La gamme fixe le prix, et les vélos attribués sont de cette gamme :
      // le client paie la gamme qu'il roule (voir plus haut).
      gamme,
      date: demande.dateDebut,
      nombrePersonnes: demande.nombrePersonnes,
      dureeHeures: demande.dureeHeures,
      options: demande.options,
      // Le prix de la plaquette ne vaut que pour une vente encaissée au
      // comptoir, que seule l'administration peut saisir.
      especes: Boolean(encaissement),
    }, reglages);

    // Pas de code de parrainage sur Octobre rose : son prix est forfaitaire.
    const codeSaisi =
      demande.codeParrainage && !octobreRose && !estSurCommande(demande.offre)
        ? normaliserCode(demande.codeParrainage)
        : null;

    const reference = genererReference();
    const token = genererToken(reference);
    const debut = new Date(`${demande.dateDebut}T00:00:00Z`);
    const fin = new Date(`${demande.dateFin}T00:00:00Z`);

    // L'heure de fin se déduit de la formule : le road trip dure le temps
    // de son créneau, Octobre rose jusqu'au retour des vélos, la location
    // libre le nombre d'heures choisi.
    const heureFin = creneauSortie
      ? creneauSortie.heureFin
      : sortiePadel
        ? blocPadel(sortiePadel).heureFin
      : estSurCommande(demande.offre)
        ? demande.heureDebut + SORTIES_SUR_COMMANDE[demande.offre].dureeHeures
      : demande.offre === "road-trip"
        ? demande.heureDebut + DUREE_ROAD_TRIP_HEURES
        : demande.heureDebut + (devisBrut.dureeHeures ?? 1);
    const email = demande.client.email.trim().toLowerCase();
    // Le créneau demandé, tel que la disponibilité le compare : le délai
    // réglé sépare le retour d'une location libre et le départ d'un groupe,
    // sur un même vélo, dans un sens comme dans l'autre.
    const creneauDemande: CreneauDuVelo = {
      debut: demande.dateDebut,
      fin: demande.dateFin,
      heureDebut,
      heureFin,
      departGroupe: departDeLaDemande(demande.offre, heureDebut, reglages),
    };
    const delai = reglages.locationLibre.delaiAvantGroupeMinutes;

    const booking = await avecRepriseConnexion(() =>
      client().$transaction(
        async (tx) => {
          // La même vente au comptoir renvoyée (réponse perdue) : reconnue
          // avant de relire les vélos, sinon le vélo qu'elle a pris la ferait
          // passer pour un créneau perdu. Le P2002 plus bas couvre deux envois
          // simultanés.
          if (encaissement?.reference) {
            const dejaVendue = await tx.payment.findUnique({
              where: { providerReference: encaissement.reference },
              select: { id: true },
            });
            if (dejaVendue) throw new TransactionDejaUtiliseeError("Cette vente est déjà enregistrée.");
          }

          // Une location libre en ligne ne prend pas les heures d'une sortie
          // en groupe réservée ce jour-là. Relu ici, dans la transaction : une
          // sortie écrite au même instant fait annuler l'une des deux par le
          // niveau Serializable (P2034), et la rejouée voit l'autre. Le
          // comptoir n'y est pas soumis.
          if (demande.offre === "location-libre" && !encaissement) {
            const sorties = (
              await tx.booking.findMany({
                where: sortiesQuiBloquentEnBase(demande.dateDebut),
                select: selectionSortie,
              })
            ).map(versSortieReservee);
            const motif = motifSortieReservee(heureDebut, heureFin - heureDebut, sorties);
            if (motif) throw new HoraireIndisponibleError(motif);
          }

          // Relecture du conflit *à l'intérieur* de la transaction : c'est
          // elle que le niveau Serializable protège d'une écriture concurrente.
          //
          // Pour Octobre rose, c'est ici que les vélos sont attribués : les
          // vélos en état, moins ceux déjà pris sur le créneau, dans l'ordre
          // d'attribution. Deux inscriptions simultanées lisent les mêmes
          // lignes : PostgreSQL en annule une (P2034), qui, rejouée, voit
          // les vélos pris par l'autre.
          let velosAttribues: { id: string; pickupPointId: string | null }[];
          // Les vélos déclarés indisponibles un jour de la période ne roulent
          // pas, quelle que soit l'offre : relus ici, comme les réservations.
          const indisponibles = await velosIndisponibles(tx, demande.dateDebut, demande.dateFin);
          if (attribueDOffice) {
            const enEtat = (
              await tx.bike.findMany({
                where: { status: { notIn: ["RETIRE", "MAINTENANCE"] } },
                select: { id: true, name: true, tier: true, pickupPointId: true },
              })
            ).filter((velo) => !indisponibles.has(velo.id));
            const occupes = await velosPrisSur(tx, creneauDemande, delai);
            const libres = ordreAttribution(
              enEtat
                .filter((velo) => !occupes.has(velo.id))
                .map((velo) => ({ ...velo, gamme: velo.tier, nom: velo.name })),
            );
            if (libres.length < devisBrut.nombrePersonnes) {
              throw new ConflitDisponibiliteError(
                messagePlacesManquantes(libres.length, Boolean(encaissement)),
              );
            }
            velosAttribues = libres.slice(0, devisBrut.nombrePersonnes);
          } else if (bike) {
            if (indisponibles.has(bike.id)) throw new ConflitDisponibiliteError(MESSAGE_VELO_INDISPONIBLE);
            if ((await velosPrisSur(tx, creneauDemande, delai, { velos: [bike.id] })).has(bike.id)) {
              throw new ConflitDisponibiliteError();
            }
            velosAttribues = [bike!];
            // Un vélo par personne : à plusieurs, d'autres vélos de la gamme
            // choisie, libres sur le créneau, relus ici même pour que le
            // niveau Serializable protège aussi leur attribution.
            if (devisBrut.nombrePersonnes > 1) {
              const memeGamme = (
                await tx.bike.findMany({
                  where: { tier: bike!.tier, id: { not: bike!.id }, status: { notIn: ["RETIRE", "MAINTENANCE"] } },
                  select: { id: true, name: true, tier: true, pickupPointId: true },
                })
              ).filter((velo) => !indisponibles.has(velo.id));
              const occupes = await velosPrisSur(tx, creneauDemande, delai, { velos: memeGamme.map((velo) => velo.id) });
              const versAttribuable = (velo: { id: string; name: string; tier: GammeVelo; pickupPointId: string | null }) => ({
                ...velo,
                gamme: velo.tier,
                nom: velo.name,
              });
              const libres = memeGamme.filter((velo) => !occupes.has(velo.id)).map(versAttribuable);
              const choisis = velosDeLaGamme(versAttribuable(bike!), libres, devisBrut.nombrePersonnes);
              if (!choisis) {
                throw new ConflitDisponibiliteError(messageVelosManquants(bike!.tier, libres.length + 1));
              }
              velosAttribues = choisis;
            }
          } else {
            // Réservation par gamme, sans vélo précis : les vélos de la gamme
            // en état, moins ceux déjà pris sur le créneau, relus ici même
            // pour que le niveau Serializable protège leur attribution, comme
            // pour Octobre rose. Deux réservations simultanées lisent les
            // mêmes lignes : PostgreSQL en annule une, qui, rejouée, voit les
            // vélos pris par l'autre.
            const deLaGamme = (
              await tx.bike.findMany({
                where: { tier: gamme!, status: { notIn: ["RETIRE", "MAINTENANCE"] } },
                select: { id: true, name: true, tier: true, pickupPointId: true },
              })
            ).filter((velo) => !indisponibles.has(velo.id));
            const occupes = await velosPrisSur(tx, creneauDemande, delai, { velos: deLaGamme.map((velo) => velo.id) });
            const libres = deLaGamme
              .filter((velo) => !occupes.has(velo.id))
              .map((velo) => ({ ...velo, gamme: velo.tier, nom: velo.name }));
            const choisis = velosLibresDeLaGamme(gamme!, libres, devisBrut.nombrePersonnes);
            if (!choisis) {
              throw new ConflitDisponibiliteError(messageVelosManquants(gamme!, libres.length));
            }
            velosAttribues = choisis;
          }

          // Le code de parrainage est revérifié et consommé **ici**, dans la même
          // transaction que l'écriture. Le vérifier avant reviendrait à
          // laisser deux clients simultanés franchir le même dernier
          // quota : chacun lirait « il reste une utilisation ».
          //
          // `updateMany` conditionné sur le compteur relu fait office de
          // verrou optimiste : s'il ne touche aucune ligne, quelqu'un est
          // passé entre-temps et le code n'est pas accordé.
          let remise: { code: string; montantXof: number } | undefined;
          if (codeSaisi) {
            const ligne = await tx.promoCode.findUnique({
              where: { code: codeSaisi },
              include: {
                partner: { select: { id: true, name: true, isActive: true } },
              },
            });

            // Un partenariat désactivé retire toute valeur à ses codes,
            // sans qu'on ait à les désactiver un par un.
            const utilisable =
              ligne && ligne.partner.isActive
                ? versCodeParrainage(ligne)
                : null;
            const controle = verifierCode(utilisable, devisBrut.totalXof);

            if (controle.valide && controle.remiseXof > 0) {
              const consomme = await tx.promoCode.updateMany({
                where: { code: codeSaisi, useCount: ligne!.useCount },
                data: { useCount: { increment: 1 } },
              });
              if (consomme.count === 1) {
                remise = { code: codeSaisi, montantXof: controle.remiseXof };
              }
            }
          }

          // Le devis définitif, remise comprise. Recalculé et non corrigé :
          // c'est `calculerDevis` qui décide des montants, partout.
          const devis = remise
            ? calculerDevis({
                offre: demande.offre,
                gamme,
                date: demande.dateDebut,
                nombrePersonnes: demande.nombrePersonnes,
                dureeHeures: demande.dureeHeures,
                options: demande.options,
                especes: Boolean(encaissement),
                remise,
              }, reglages)
            : devisBrut;

          // Le client est créé au fil de l'eau, sans compte (§2.2). Une
          // fiche existante n'est jamais réécrite, pas même pour compléter
          // un téléphone manquant : n'importe qui peut réserver avec
          // l'adresse d'un autre, et y aurait laissé son propre numéro, que
          // l'équipe aurait ensuite appelé en croyant joindre le client. Ce
          // que la personne a saisi est gardé sur la réservation elle-même
          // (contact*).
          const prenom = demande.client.prenom.trim();
          const nom = demande.client.nom.trim();
          const telephone = demande.client.telephone?.trim() || undefined;
          // `upsert` sans rien à mettre à jour : deux réservations
          // simultanées d'un nouveau client ne se heurtent pas à l'unicité
          // de l'adresse.
          const customer = await tx.customer.upsert({
            where: { email },
            create: { email, firstName: prenom, lastName: nom, phone: telephone },
            update: {},
          });

          return tx.booking.create({
            data: {
              reference,
              // Voir demo.ts : la reservation nait en attente, seul le
              // paiement verifie la confirme. Sauf la vente au comptoir :
              // l'argent est deja encaisse, elle nait confirmee.
              status: encaissement ? "CONFIRMEE" : "EN_ATTENTE_PAIEMENT",
              confirmedAt: encaissement ? new Date() : undefined,
              offer: OFFRE_EN_BASE[demande.offre],
              peopleCount: devis.nombrePersonnes,
              durationHours: devis.dureeHeures,
              customerId: customer.id,
              contactFirstName: prenom,
              contactLastName: nom,
              contactPhone: telephone,
              pickupPointId: velosAttribues[0].pickupPointId,
              startDate: debut,
              endDate: fin,
              startHour: heureDebut,
              endHour: heureFin,
              // L'horaire exact d'une sortie réglée à la minute : le client garde
              // celui qu'il a payé, même si le réglage change ensuite.
              startTime: sortiePadel?.depart,
              endTime: sortiePadel?.retour,
              days: nombreDeJours(demande.dateDebut, demande.dateFin),
              subtotalXof: devis.sousTotalXof,
              optionsXof: devis.optionsXof,
              discountXof: devis.remiseXof,
              depositXof: devis.cautionXof,
              totalXof: devis.totalXof,
              accessTokenHash: hacherToken(token),
              notes: demande.message,
              // Une ligne par vélo. Pour Octobre rose, un vélo par
              // participant, chacun au prix d'une place ; ailleurs, le vélo
              // choisi porte toute la location.
              items: {
                create: velosAttribues.map((velo) => {
                  const prixLigne =
                    velosAttribues.length > 1
                      ? Math.round(devis.sousTotalXof / velosAttribues.length)
                      : devis.sousTotalXof;
                  return {
                    bikeId: velo.id,
                    startDate: debut,
                    endDate: fin,
                    startHour: heureDebut,
                    endHour: heureFin,
                    unitPriceXof: prixLigne,
                    lineTotalXof: prixLigne,
                  };
                }),
              },
              options: {
                create: devis.optionsDetaillees.map((ligne) => ({
                  code: ligne.option.code,
                  label: ligne.option.libelle,
                  priceXof: ligne.montantXof,
                  quantity: ligne.quantite,
                })),
              },
              // L'utilisation du code : c'est elle qui rattache ce client
              // au partenaire, et le montant y est figé car la valeur du
              // code peut changer par la suite.
              ...(remise
                ? {
                    promoUsage: {
                      create: {
                        promoCode: remise.code,
                        discountXof: remise.montantXof,
                        // Figée au taux du jour : recalculer une commission
                        // de l'an dernier avec le taux d'aujourd'hui
                        // fausserait l'historique des versements.
                        commissionXof: commissionPour(devis.totalXof),
                        // Payée au comptoir : le client est acquis au
                        // partenaire tout de suite, comme à la confirmation
                        // d'un paiement en ligne.
                        ...(encaissement
                          ? { status: "VALIDE" as const, validatedAt: new Date() }
                          : {}),
                      },
                    },
                  }
                : {}),
              // Une seule ligne de paiement : celle réglée en ligne, encore
              // à l'état INITIE tant que SasPay n'a rien confirmé, ou celle
              // des espèces reçues au comptoir, réussie d'emblée et signée
              // du nom de qui les a reçues.
              //
              // La caution de la location libre n'en crée aucune, et c'est
              // volontaire : elle est remise en espèces au coordinateur au
              // départ, puis rendue au retour. L'enregistrer ici comme
              // « encaissée » ferait apparaître en comptabilité un argent
              // qui n'est jamais passé par la plateforme.
              payments: {
                create: [
                  {
                    provider:
                      demande.moyenPaiement === "ESPECES"
                        ? "ESPECES"
                        : "SASPAY",
                    method: demande.moyenPaiement,
                    status: encaissement ? "REUSSI" : "INITIE",
                    amountXof: devis.totalXof,
                    isDeposit: false,
                    collectedBy: encaissement?.par,
                    providerReference: encaissement?.reference,
                  },
                ],
              },
            },
            include: inclusionReservation,
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          // Le pooler Supabase ferme les connexions inactives : le premier
          // appel après une accalmie passe d'abord par une reconnexion, qui
          // mange à elle seule les 5 secondes accordées par défaut. Le
          // client voyait alors une erreur sur une réservation parfaitement
          // valable. Ces délais laissent la place à cette reconnexion sans
          // rien changer au verrouillage.
          maxWait: DELAI_ATTENTE_MS,
          timeout: DELAI_TRANSACTION_MS,
        },
      ),
    ).catch((erreur: unknown) => {
      // La référence d'une saisie au comptoir déjà rangée : la même vente
      // revient une seconde fois. Rien n'a été écrit par cet appel-ci.
      if (
        encaissement?.reference &&
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === "P2002" &&
        String(erreur.meta?.target ?? "").includes("providerReference")
      ) {
        throw new TransactionDejaUtiliseeError("Cette vente est déjà enregistrée.");
      }
      throw erreur;
    });

    return { reservation: versReservation(booking), token };
  },

  async trouverReservationParToken(token: string) {
    const reference = lireToken(token);
    if (!reference) return null;

    const booking = await client().booking.findUnique({
      where: { reference },
      include: inclusionReservation,
    });
    if (!booking || booking.accessTokenHash !== hacherToken(token)) return null;
    return versReservation(booking);
  },

  async trouverReservationParReference(reference: string) {
    const booking = await client().booking.findUnique({
      where: { reference: reference.toUpperCase() },
      include: inclusionReservation,
    });
    return booking ? versReservation(booking) : null;
  },

  async trouverReservationParPaiement(referencePaiement: string) {
    const paiement = await client().payment.findUnique({
      where: { providerReference: referencePaiement },
      select: { booking: { include: inclusionReservation } },
    });
    return paiement ? versReservation(paiement.booking) : null;
  },

  async annulerReservation(reference: string, options?: { rembourseAuComptoir?: boolean }) {
    return client().$transaction(
      async (tx) => {
        const cible = reference.toUpperCase();
        const comptoir = Boolean(options?.rembourseAuComptoir);

        // Transition sous condition : seul l'appel qui annule réellement
        // renvoie la réservation. Un appel concurrent, ou sur une réservation
        // déjà annulée, partie ou terminée, renvoie null et n'a rien écrit :
        // ni seconde annulation, ni second remboursement, ni email en double.
        // Une vente au comptoir ne s'annule que tant que le vélo n'est pas
        // parti, pour qu'un départ noté au même instant ne soit pas défait.
        const passage = await tx.booking.updateMany({
          where: {
            reference: cible,
            status: comptoir ? "CONFIRMEE" : { in: ["EN_ATTENTE_PAIEMENT", "CONFIRMEE"] },
          },
          data: { status: "ANNULEE", cancelledAt: new Date() },
        });
        if (passage.count === 0) return null;

        if (comptoir) {
          // L'argent est rendu sur-le-champ, en entier : le paiement passe à
          // REMBOURSE, daté, avec le montant rendu.
          const paiements = await tx.payment.findMany({
            where: { booking: { reference: cible }, isDeposit: false, method: "ESPECES", status: "REUSSI" },
            select: { id: true, amountXof: true },
          });
          for (const paiement of paiements) {
            await tx.payment.update({
              where: { id: paiement.id },
              data: { status: "REMBOURSE", refundedAt: new Date(), refundedXof: paiement.amountXof },
            });
          }
        }

        const booking = await tx.booking.findUniqueOrThrow({
          where: { reference: cible },
          include: inclusionReservation,
        });

        // Le code de parrainage retourne au pot : son quota avait été
        // réservé à la création, il n'a plus lieu d'être retenu. Sans
        // cela, une poignée d'annulations épuiserait un code que
        // personne n'a réellement utilisé.
        //
        // Seuls les usages encore en attente sont libérés : un usage
        // déjà validé correspond à un paiement encaissé, et le rendre
        // effacerait un client que le partenaire a bel et bien apporté.
        // Sauf la vente au comptoir annulée et remboursée sur-le-champ :
        // c'était une erreur de saisie, personne n'a été apporté.
        const libere = await tx.promoUsage.updateMany({
          where: { bookingId: booking.id, status: comptoir ? { in: ["EN_ATTENTE", "VALIDE"] } : "EN_ATTENTE" },
          data: { status: "ANNULE" },
        });

        if (libere.count === 1) {
          const usage = await tx.promoUsage.findUnique({
            where: { bookingId: booking.id },
            select: { promoCode: true },
          });
          if (usage) {
            await tx.promoCode.update({
              where: { code: usage.promoCode },
              data: { useCount: { decrement: 1 } },
            });
          }
        }

        return versReservation(booking);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async noterRemboursementEspeces(reference: string, montantXof: number) {
    const cible = reference.toUpperCase();
    // Sous condition, lui aussi : un second clic ne rend pas l'argent une
    // seconde fois.
    const { count } = await client().payment.updateMany({
      where: {
        booking: { reference: cible, status: "ANNULEE" },
        isDeposit: false,
        method: "ESPECES",
        status: "REUSSI",
      },
      data: { status: "REMBOURSE", refundedAt: new Date(), refundedXof: montantXof },
    });
    if (count === 0) return null;
    const booking = await client().booking.findUnique({ where: { reference: cible }, include: inclusionReservation });
    return booking ? versReservation(booking) : null;
  },

  async modifierVenteEspeces(reference, modification): Promise<ResultatModificationVente> {
    // Les réglages des produits, lus ici même comme à la vente : le prix de
    // Padel bike ne vient jamais de l'appelant.
    const reglages = await lireReglagesAvec(lireParametre);
    const cible = reference.toUpperCase();
    try {
      return await avecRepriseConnexion(() =>
        client().$transaction(
          async (tx): Promise<ResultatModificationVente> => {
            const booking = await tx.booking.findUnique({ where: { reference: cible }, include: inclusionReservation });
            if (!booking) return { ok: false, raison: "introuvable" };
            const avant = versReservation(booking);
            // Les vélos de la vente et leur gamme, relus ici : celle du premier fixe le prix.
            const gammes = new Map(
              (
                await tx.bike.findMany({
                  where: { id: { in: booking.items.map((item) => item.bikeId) } },
                  select: { id: true, tier: true },
                })
              ).map((bike) => [bike.id, bike.tier]),
            );
            const actuels: VeloAttribuable[] = booking.items.flatMap((item) => {
              const gamme = gammes.get(item.bikeId);
              return gamme ? [{ id: item.bikeId, nom: item.bike.name, gamme }] : [];
            });
            const gamme = actuels[0]?.gamme;

            // Tous les contrôles avant la moindre écriture : un refus ne laisse rien derrière lui.
            const preparation = preparerModification(avant, gamme, modification, reglages, aujourdhui());
            if (preparation.etape === "refus") return preparation.resultat;
            if (preparation.etape === "deja") {
              return { ok: true, deja: true, reservation: avant, avant, velosRetires: [], velosAjoutes: [] };
            }
            const { calcul, prevue } = preparation;
            const jour = new Date(`${calcul.date}T00:00:00Z`);

            // Les vélos, revus quand le nombre ou le créneau change, relus ici
            // même : le niveau Serializable protège leur attribution, deux
            // modifications ne prennent pas le même vélo. Ceux de la vente ne
            // la gênent pas, ceux des autres réservations si.
            const revoir =
              !estOffreGroupe(avant.offre) &&
              (calcul.creneauChange || calcul.nombrePersonnes !== avant.nombrePersonnes);
            let choix: { gardes: VeloAttribuable[]; retires: VeloAttribuable[]; ajoutes: VeloAttribuable[] } = {
              gardes: actuels,
              retires: [],
              ajoutes: [],
            };
            if (revoir) {
              const enEtat = await tx.bike.findMany({
                where: { status: { notIn: ["RETIRE", "MAINTENANCE"] } },
                select: { id: true, name: true, tier: true },
              });
              const indisponibles = await velosIndisponibles(tx, calcul.date, calcul.date);
              // Le délai réglé entre le retour d'une location libre et le
              // départ d'un groupe compte, comme à la vente.
              const occupes = await velosPrisSur(
                tx,
                {
                  debut: calcul.date,
                  fin: calcul.date,
                  heureDebut: calcul.heureDebut,
                  heureFin: calcul.heureFin,
                  departGroupe: departDuGroupe({
                    offre: avant.offre,
                    heureDebut: calcul.heureDebut,
                    depart: calcul.horaire?.depart,
                  }),
                },
                reglages.locationLibre.delaiAvantGroupeMinutes,
                { sauf: booking.id },
              );
              const issue = velosApresModification({
                offre: avant.offre,
                gamme,
                actuels,
                nombre: calcul.nombrePersonnes,
                creneauChange: calcul.creneauChange,
                libres: enEtat
                  .filter((bike) => !indisponibles.has(bike.id) && !occupes.has(bike.id))
                  .map((bike) => ({ id: bike.id, nom: bike.name, gamme: bike.tier })),
                parcParGamme: compterParGamme(enEtat.map((bike) => ({ gamme: bike.tier }))),
              });
              if (!issue.ok) {
                return { ok: false, raison: "velos", message: messageVelosModification(avant.offre, gamme, issue.disponibles) };
              }
              choix = issue;
            }

            // Le client : une fiche existante n'est jamais réécrite, comme à la
            // vente ; une autre adresse rattache la vente à la fiche de cette
            // adresse, créée au besoin.
            let customerId = booking.customerId;
            if (prevue.client.email !== avant.client.email) {
              const customer = await tx.customer.upsert({
                where: { email: prevue.client.email },
                create: {
                  email: prevue.client.email,
                  firstName: prevue.client.prenom,
                  lastName: prevue.client.nom,
                  phone: prevue.client.telephone,
                },
                update: {},
              });
              customerId = customer.id;
            }

            // La vente, sous condition du total que l'écran a vu.
            const { count } = await tx.booking.updateMany({
              where: {
                id: booking.id,
                totalXof: modification.totalAttenduXof,
                status: { in: ["CONFIRMEE", "EN_COURS", "TERMINEE"] },
              },
              data: {
                // Partie ou terminée, puis déplacée à un jour à venir : elle
                // repasse à « confirmée », le départ se notera de nouveau.
                ...(prevue.statut !== avant.statut ? { status: prevue.statut } : {}),
                customerId,
                contactFirstName: prevue.client.prenom,
                contactLastName: prevue.client.nom,
                // Vide plutôt que nul : sans téléphone, la fiche ne prête pas le sien.
                contactPhone: prevue.client.telephone ?? "",
                peopleCount: calcul.nombrePersonnes,
                ...(avant.offre === "location-libre" ? { durationHours: calcul.dureeHeures ?? null } : {}),
                ...(calcul.creneauChange
                  ? {
                      startDate: jour,
                      endDate: jour,
                      days: nombreDeJours(calcul.date, calcul.date),
                      startHour: calcul.heureDebut,
                      endHour: calcul.heureFin,
                      startTime: calcul.horaire?.depart ?? null,
                      endTime: calcul.horaire?.retour ?? null,
                    }
                  : {}),
                subtotalXof: calcul.sousTotalXof,
                discountXof: calcul.remiseXof,
                depositXof: calcul.cautionXof,
                totalXof: calcul.totalXof,
              },
            });
            if (count !== 1) throw new EcritureAbandonnee({ ok: false, raison: "changee", totalXof: avant.totalXof });

            if (revoir) {
              if (choix.retires.length > 0) {
                await tx.bookingItem.deleteMany({
                  where: { bookingId: booking.id, bikeId: { in: choix.retires.map((velo) => velo.id) } },
                });
              }
              if (calcul.creneauChange) {
                await tx.bookingItem.updateMany({
                  where: { bookingId: booking.id },
                  data: { startDate: jour, endDate: jour, startHour: calcul.heureDebut, endHour: calcul.heureFin },
                });
              }
              if (choix.ajoutes.length > 0) {
                await tx.bookingItem.createMany({
                  data: choix.ajoutes.map((velo) => ({
                    bookingId: booking.id,
                    bikeId: velo.id,
                    startDate: jour,
                    endDate: jour,
                    startHour: calcul.heureDebut,
                    endHour: calcul.heureFin,
                    unitPriceXof: 0,
                    lineTotalXof: 0,
                  })),
                });
              }
            }
            if (revoir || calcul.recalcule) {
              const nombre = revoir ? choix.gardes.length + choix.ajoutes.length : booking.items.length;
              const prixLigne = prixParLigne(calcul.sousTotalXof, nombre);
              await tx.bookingItem.updateMany({
                where: { bookingId: booking.id },
                data: { unitPriceXof: prixLigne, lineTotalXof: prixLigne },
              });
            }

            // Le paiement en espèces : le nouveau montant, et qui l'a reçu.
            const paiement = booking.payments.find((ligne) => !ligne.isDeposit);
            if (paiement) {
              await tx.payment.update({
                where: { id: paiement.id },
                data: {
                  amountXof: calcul.totalXof,
                  collectedBy: prevue.paiements.find((ligne) => !ligne.estCaution)?.encaissePar ?? null,
                },
              });
            }
            // Le code de parrainage suit le nouveau montant : la remise et la
            // commission du partenaire, comme à la vente.
            if (calcul.recalcule && booking.promoUsage) {
              await tx.promoUsage.update({
                where: { bookingId: booking.id },
                data: { discountXof: calcul.remiseXof, commissionXof: commissionPour(calcul.totalXof) },
              });
            }

            const apres = versReservation(
              await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, include: inclusionReservation }),
            );
            const velosRetires = choix.retires.map((velo) => velo.nom);
            const velosAjoutes = choix.ajoutes.map((velo) => velo.nom);
            const ligne = await tx.journalEvenement.create({
              data: {
                type: "vente-modifiee",
                reference: apres.reference,
                details: detailsVenteModifiee(
                  avant,
                  apres,
                  { retires: velosRetires, ajoutes: velosAjoutes },
                  modification.remettreAuPrixDuComptoir === true,
                ) as Prisma.InputJsonObject,
                auteur: modification.par,
              },
            });
            return { ok: true, deja: false, reservation: apres, avant, evenement: versEvenement(ligne), velosRetires, velosAjoutes };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            maxWait: DELAI_ATTENTE_MS,
            timeout: DELAI_TRANSACTION_MS,
          },
        ),
      );
    } catch (erreur) {
      if (erreur instanceof EcritureAbandonnee) return erreur.resultat;
      throw erreur;
    }
  },

  async purgerDemandesNonPayees(creeesAvant: string, limite = 200): Promise<ResultatEffacementDemandes> {
    const avant = new Date(creeesAvant);
    // Une demande jamais payée, assez ancienne, sans avis (un avis suppose
    // une sortie terminée : il ne devrait pas exister, mais on n'efface pas
    // ce qu'un client a écrit).
    const aEffacer = (): Prisma.BookingWhereInput => ({
      ...jamaisPayeeEnBase(),
      createdAt: { lt: avant },
      review: { is: null },
    });
    const candidates = await client().booking.findMany({
      where: aEffacer(),
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: Math.max(1, Math.min(limite, 1000)),
    });

    const references: string[] = [];
    let clients = 0;
    for (const { id } of candidates) {
      try {
        const effacee = await client().$transaction(
          async (tx) => {
            // Revérifié ici, dans la transaction qui efface : un paiement
            // tardif confirmé entre-temps la rend visible, elle reste.
            const booking = await tx.booking.findFirst({
              where: { id, ...aEffacer() },
              select: {
                id: true,
                reference: true,
                customerId: true,
                promoUsage: { select: { promoCode: true, status: true } },
              },
            });
            if (!booking) return null;

            // Le quota du code de parrainage revient au pot, comme à
            // l'annulation : il avait été retenu à la création.
            if (booking.promoUsage?.status === "EN_ATTENTE") {
              await tx.promoCode.update({
                where: { code: booking.promoUsage.promoCode },
                data: { useCount: { decrement: 1 } },
              });
            }
            await tx.promoUsage.deleteMany({ where: { bookingId: booking.id } });
            await tx.payment.deleteMany({ where: { bookingId: booking.id } });
            await tx.bookingOption.deleteMany({ where: { bookingId: booking.id } });
            await tx.bookingItem.deleteMany({ where: { bookingId: booking.id } });
            // La capture de réduction qu'elle avait prise ne la retenait plus
            // depuis la fin du délai de paiement (`raisonPreuveInutilisable`) :
            // elle redevient libre, « pas encore servie », pour son client.
            await tx.preuveReduction.updateMany({
              where: { reference: booking.reference },
              data: { reference: null },
            });
            // La ligne qu'une version antérieure du site écrivait au journal
            // dès la création d'une demande en ligne : elle ne racontait
            // qu'une demande jamais payée, elle part avec elle.
            await tx.journalEvenement.deleteMany({
              where: { reference: booking.reference, type: "reservation-groupe", auteur: auteurAuJournal() },
            });
            await tx.booking.delete({ where: { id: booking.id } });

            // La fiche du client, s'il n'a plus aucune réservation ni avis.
            const fiche = await tx.customer.deleteMany({
              where: { id: booking.customerId, bookings: { none: {} }, reviews: { none: {} } },
            });
            return { reference: booking.reference, client: fiche.count === 1 };
          },
          {
            // Comme la confirmation : un paiement tardif confirmé au même
            // instant ne peut pas réussir en même temps que l'effacement.
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            maxWait: DELAI_ATTENTE_MS,
            timeout: DELAI_TRANSACTION_MS,
          },
        );
        if (effacee) {
          references.push(effacee.reference);
          if (effacee.client) clients += 1;
        }
      } catch (erreur) {
        // Une demande qui résiste (conflit, connexion) sera reprise demain.
        console.error(`[effacement] demande ${id} non effacée`, erreur);
      }
    }
    return { references, clients };
  },

  async listerRappelsAEnvoyer(date: DateISO) {
    const bookings = await client().booking.findMany({
      where: {
        status: "CONFIRMEE",
        startDate: new Date(`${date}T00:00:00Z`),
        reminderSentAt: null,
      },
      include: inclusionReservation,
      orderBy: { startHour: "asc" },
    });
    return bookings.map(versReservation);
  },

  async retenirRappel(reservationId: string) {
    // Conditionnel : seul l'appel qui trouve encore le champ vide l'écrit.
    const { count } = await client().booking.updateMany({
      where: { id: reservationId, reminderSentAt: null },
      data: { reminderSentAt: new Date() },
    });
    return count === 1;
  },

  async libererRappel(reservationId: string) {
    await client().booking.updateMany({
      where: { id: reservationId },
      data: { reminderSentAt: null },
    });
  },

  async listerReservations(options) {
    // Les demandes jamais payées restent invisibles (décision 27), sauf pour
    // les contrôles du site qui les demandent expressément.
    const where: Prisma.BookingWhereInput = options?.inclureNonPayees ? {} : reservationVisible();
    if (options?.statut) where.status = options.statut;
    if (options?.depuis)
      where.endDate = { gte: new Date(`${options.depuis}T00:00:00Z`) };
    if (options?.jusqua)
      where.startDate = { lte: new Date(`${options.jusqua}T00:00:00Z`) };

    const bookings = await client().booking.findMany({
      where,
      include: inclusionReservation,
      orderBy: { startDate: "desc" },
    });
    return bookings.map(versReservation);
  },

  /**
   * Fait passer une réservation payée en CONFIRMEE.
   *
   * Deux appels peuvent arriver en même temps, le navigateur du client
   * et le webhook de SasPay signalent le même paiement. La transition
   * est donc **conditionnelle** : `updateMany` filtre sur le statut de
   * départ, et seul l'appel qui modifie réellement une ligne considère
   * avoir confirmé. Le second se voit répondre `dejaConfirmee`, et aucun
   * second email ne part.
   *
   * L'unicité de `providerReference` en base interdit par ailleurs qu'un
   * même identifiant de transaction serve à deux réservations : la
   * violation remonte ici en `TransactionDejaUtiliseeError`.
   */
  async confirmerPaiement(reference: string, referenceTransaction?: string) {
    try {
      // Le délai réglé entre le retour d'une location libre et le départ d'un
      // groupe, lu avant la transaction : il compte quand un paiement en
      // retard fait revérifier les vélos.
      const delai = await lireDelaiAvantGroupe();
      return await avecRepriseConnexion(() => client().$transaction(
        async (tx) => {
          const existante = await tx.booking.findUnique({
            where: { reference },
            select: {
              id: true,
              status: true,
              createdAt: true,
              offer: true,
              startDate: true,
              startHour: true,
              endHour: true,
              startTime: true,
              items: {
                select: {
                  id: true,
                  bikeId: true,
                  startDate: true,
                  endDate: true,
                  startHour: true,
                  endHour: true,
                  startMinute: true,
                  endMinute: true,
                  bike: { select: { status: true, tier: true } },
                },
              },
            },
          });
          if (!existante) return null;

          // Un panier expiré ne bloquait plus le vélo : quelqu'un a pu le
          // reprendre pendant que ce client payait. Le contrôle qui fait foi
          // est ici, dans la transaction qui confirme, en isolation
          // sérialisable comme la création : une réservation du même
          // créneau ne peut pas se glisser entre lui et la confirmation.
          if (
            existante.status === "EN_ATTENTE_PAIEMENT" &&
            panierExpire(existante.createdAt.toISOString())
          ) {
            // Une location libre payée en retard : une sortie en groupe
            // réservée depuis l'expiration de son panier a pris ses heures,
            // même avec d'autres vélos. Relu ici, dans la transaction qui
            // confirme : rien n'est confirmé, le paiement est à rembourser.
            if (existante.offer === OFFRE_EN_BASE["location-libre"]) {
              const sortiesDepuis = (
                await tx.booking.findMany({
                  where: sortiesQuiBloquentEnBase(
                    versISO(existante.startDate),
                    new Date(expirationDuPanier(existante.createdAt.toISOString())),
                  ),
                  select: selectionSortie,
                })
              ).map(versSortieReservee);
              const priseParUneSortie = sortiePriseApresExpiration(
                { offre: "location-libre", heureDebut: existante.startHour, heureFin: existante.endHour },
                sortiesDepuis,
              );
              if (priseParUneSortie) throw new ConflitDisponibiliteError(priseParUneSortie);
            }
            // Une offre de groupe porte ses minutes : ses vélos repris
            // entre-temps se remplacent par d'autres libres sur tout le
            // créneau, relus ici même (décision 6). Plus assez de vélos :
            // rien n'est confirmé, le paiement sera remboursé.
            const premiere = existante.items[0];
            const aLaMinute =
              existante.items.length > 0 && existante.items.every((l) => l.startMinute !== null && l.endMinute !== null);
            if (aLaMinute && premiere.startMinute !== null && premiere.endMinute !== null) {
              const remplacants = remplacantsDesVelosRepris(
                await lireParcDuJour(tx, versISO(premiere.startDate), delai),
                { debutMinute: premiere.startMinute, finMinute: premiere.endMinute },
                existante.items.map((l) => ({ veloId: l.bikeId, gamme: l.bike.tier })),
                existante.offer === "GBASHI_GROUPE",
              );
              if (!remplacants) throw new ConflitDisponibiliteError();
              for (const { veloId, remplacant } of remplacants) {
                const ligne = existante.items.find((l) => l.bikeId === veloId);
                if (ligne) await tx.bookingItem.update({ where: { id: ligne.id }, data: { bikeId: remplacant.id } });
              }
            }
            for (const ligne of aLaMinute ? [] : existante.items) {
              // Passé à l'atelier ou retiré entre-temps : plus libre non plus
              // (même règle qu'`estDisponible`).
              if (ligne.bike.status === "RETIRE" || ligne.bike.status === "MAINTENANCE") {
                throw new ConflitDisponibiliteError();
              }
              // Les réservations qui recouvrent ses jours et ses heures
              // pleines, puis celles qui recouvrent vraiment ses minutes
              // (src/lib/disponibilite) : un groupe parti à 8 h 30 n'a pas
              // repris les vélos d'un groupe de 8 h à 8 h 30, qui sont donc
              // encore libres pour lui (décision n° 6). À l'heure pleine,
              // rien ne change : les minutes d'une telle réservation sont
              // ses heures. Et celles qui ne laissent pas le délai réglé entre
              // le retour d'une location libre et le départ d'un groupe.
              const marge = margeDuDelai(delai);
              const autres = await tx.bookingItem.findMany({
                where: {
                  bikeId: ligne.bikeId,
                  booking: bookingBloquant(),
                  bookingId: { not: existante.id },
                  startDate: { lte: ligne.endDate },
                  endDate: { gte: ligne.startDate },
                  startHour: { lt: ligne.endHour + marge },
                  endHour: { gt: ligne.startHour - marge },
                },
                select: selectionLigneDuVelo,
              });
              const cetteLigne: CreneauDuVelo = {
                debut: versISO(ligne.startDate),
                fin: versISO(ligne.endDate),
                heureDebut: ligne.startHour,
                heureFin: ligne.endHour,
                minuteDebut: ligne.startMinute,
                minuteFin: ligne.endMinute,
                departGroupe: departDuGroupe({
                  offre: OFFRE_DU_DOMAINE[existante.offer],
                  heureDebut: ligne.startHour,
                  minuteDebut: ligne.startMinute,
                  depart: existante.startTime,
                }),
              };
              const creneau = minutesDeLigne(cetteLigne);
              const repris = autres.some((autre) => {
                const sienne = versCreneauDuVelo(autre);
                return (
                  (creneauxSeChevauchent(cetteLigne, sienne) && seChevauchent(creneau, minutesDeLigne(sienne))) ||
                  delaiAvantGroupeManque(cetteLigne, sienne, delai)
                );
              });
              if (repris) throw new ConflitDisponibiliteError();
              // Déclaré indisponible entre-temps un jour de la sortie : le
              // vélo n'est plus libre non plus (même règle qu'`estDisponible`).
              const indisponible = await tx.indisponibiliteVelo.findFirst({
                where: { bikeId: ligne.bikeId, date: { gte: ligne.startDate, lte: ligne.endDate } },
                select: { id: true },
              });
              if (indisponible) throw new ConflitDisponibiliteError(MESSAGE_VELO_INDISPONIBLE);
            }
          }

          const passage = await tx.booking.updateMany({
            where: { id: existante.id, status: "EN_ATTENTE_PAIEMENT" },
            data: { status: "CONFIRMEE", confirmedAt: new Date() },
          });

          if (passage.count === 1) {
            // Une transaction déjà notée sur ce paiement, et une autre qui
            // le confirme : la première serait effacée sans trace. Elle peut
            // être un premier paiement à rembourser ; le journal la garde.
            if (referenceTransaction) {
              const autre = await tx.payment.findFirst({
                where: {
                  bookingId: existante.id,
                  isDeposit: false,
                  providerReference: { not: null },
                  NOT: { providerReference: referenceTransaction },
                },
                select: { providerReference: true },
              });
              if (autre) {
                console.warn(
                  `[paiement] ${reference} : la transaction ${referenceTransaction} remplace ${autre.providerReference}, déjà notée sur ce paiement. Vérifiez un double paiement.`,
                );
              }
            }
            await tx.payment.updateMany({
              where: { bookingId: existante.id, isDeposit: false },
              data: {
                status: "REUSSI",
                ...(referenceTransaction
                  ? { providerReference: referenceTransaction }
                  : {}),
              },
            });

            // Le code de parrainage n'est acquis au partenaire qu'ici,
            // dans la transaction qui confirme le paiement. Le compter à
            // la création aurait crédité le partenaire de clients qui
            // n'ont jamais payé.
            //
            // Le filtre sur EN_ATTENTE interdit le double comptage : un
            // webhook rejoué ne trouve plus rien à valider. Et comme
            // `passage.count === 1` ne vaut que pour le premier appel,
            // deux notifications simultanées ne valident qu'une fois.
            await tx.promoUsage.updateMany({
              where: { bookingId: existante.id, status: "EN_ATTENTE" },
              data: { status: "VALIDE", validatedAt: new Date() },
            });
          }

          const booking = await tx.booking.findUnique({
            where: { id: existante.id },
            include: inclusionReservation,
          });
          if (!booking) return null;
          const reservation = versReservation(booking);

          // Une offre de groupe payée en ligne entre au journal ici, dans la
          // transaction qui la confirme : jamais avant le paiement (décision 27).
          if (passage.count === 1 && estOffreGroupe(reservation.offre)) {
            await tx.journalEvenement.create({
              data: {
                type: "reservation-groupe",
                reference: booking.reference,
                details: detailsReservationGroupePayee(reservation) as Prisma.InputJsonObject,
                auteur: auteurAuJournal(),
              },
            });
          }

          return {
            reservation,
            dejaConfirmee: passage.count === 0,
          };
        },
        {
          // Comme à la création : une confirmation et une réservation
          // concurrentes du même créneau ne peuvent pas réussir toutes les
          // deux. PostgreSQL en annule une, que `avecRepriseConnexion`
          // rejoue (P2034) ; rejouée, elle voit l'autre.
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          // Même raison qu'à la création : la reconnexion au pooler ne doit
          // pas consommer à elle seule le budget de la transaction.
          maxWait: DELAI_ATTENTE_MS,
          timeout: DELAI_TRANSACTION_MS,
        },
      ));
    } catch (erreur) {
      if (
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === "P2002"
      ) {
        throw new TransactionDejaUtiliseeError();
      }
      throw erreur;
    }
  },

  async marquerDepart(reference: string) {
    return changerStatutReservation(reference, "EN_COURS");
  },

  async marquerRetour(reference: string) {
    return changerStatutReservation(reference, "TERMINEE");
  },

  async creerVelo(champs) {
    // Le slug est l'adresse publique du vélo : il se déduit du nom et
    // se suffixe en cas de doublon, plutôt que d'échouer sur la
    // contrainte d'unicité au visage de l'exploitant.
    const base = slugifier(champs.nom);
    const voisins = await client().bike.findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
    });
    const pris = new Set(voisins.map((bike) => bike.slug));
    let slug = base;
    for (let suffixe = 2; pris.has(slug); suffixe += 1)
      slug = `${base}-${suffixe}`;

    const bike = await client().bike.create({
      data: {
        slug,
        name: champs.nom,
        category: champs.categorie,
        tier: champs.gamme,
        size: champs.taille,
        status: "DISPONIBLE",
        shortPitch: champs.accroche,
        description: champs.description,
        weightKg: champs.poidsKg,
        gearCount: champs.vitesses,
        maxLoadKg: champs.chargeMaxKg,
        suggestedRangeKm: champs.autonomieConseilleeKm,
        includedEquipment: champs.equipementInclus,
        heroImageUrl: champs.photo ?? null,
        videoUrl: champs.video ?? null,
        ...(champs.pointDeRetraitId
          ? { pickupPointId: champs.pointDeRetraitId }
          : {}),
      },
      include: {
        reviews: { where: { isPublished: true }, select: { rating: true } },
      },
    });
    return versVelo(bike);
  },

  async lireParametreAdmin(cle: string) {
    const ligne = await client().parametreAdmin.findUnique({ where: { cle } });
    return ligne?.valeur ?? null;
  },

  async ecrireParametreAdmin(cle: string, valeur: string) {
    await client().parametreAdmin.upsert({
      where: { cle },
      create: { cle, valeur },
      update: { valeur },
    });
  },

  async effacerParametreAdmin(cle: string) {
    await client().parametreAdmin.deleteMany({ where: { cle } });
  },

  async avancerParametreAdmin(cle: string, valeur: number) {
    // Une seule requête : l'insertion, ou la mise à jour à condition que la
    // nouvelle valeur dépasse l'ancienne. Deux requêtes simultanées avec le
    // même code ne peuvent donc pas réussir toutes les deux.
    const lignes = await client().$queryRaw<{ cle: string }[]>`
      INSERT INTO "ParametreAdmin" ("cle", "valeur", "updatedAt")
      VALUES (${cle}, ${String(valeur)}, NOW())
      ON CONFLICT ("cle") DO UPDATE SET "valeur" = EXCLUDED."valeur", "updatedAt" = NOW()
      WHERE "ParametreAdmin"."valeur" ~ '^-?[0-9]+$'
        AND "ParametreAdmin"."valeur"::bigint < EXCLUDED."valeur"::bigint
      RETURNING "cle"`;
    return lignes.length === 1;
  },

  async compterEssai(cle: string, fenetreSecondes: number) {
    const lignes = await client().$queryRaw<{ nombre: number }[]>`
      INSERT INTO "CompteurEssais" ("cle", "nombre", "expireLe")
      VALUES (${cle}, 1, NOW() + make_interval(secs => ${fenetreSecondes}))
      ON CONFLICT ("cle") DO UPDATE SET
        "nombre" = CASE WHEN "CompteurEssais"."expireLe" < NOW() THEN 1 ELSE "CompteurEssais"."nombre" + 1 END,
        "expireLe" = CASE WHEN "CompteurEssais"."expireLe" < NOW()
          THEN NOW() + make_interval(secs => ${fenetreSecondes}) ELSE "CompteurEssais"."expireLe" END
      RETURNING "nombre"`;
    return Number(lignes[0]?.nombre ?? 1);
  },

  async effacerCompteur(cle: string) {
    await client().compteurEssais.deleteMany({ where: { cle } });
  },

  async marquerTransactionRecue(reference: string, referenceTransaction: string) {
    const booking = await client().booking.findUnique({
      where: { reference: reference.toUpperCase() },
      select: { id: true },
    });
    if (!booking) return;
    try {
      await client().payment.updateMany({
        where: { bookingId: booking.id, isDeposit: false, providerReference: null },
        data: { providerReference: referenceTransaction },
      });
    } catch (erreur) {
      // Déjà notée sur une autre réservation : elle est donc déjà bloquée.
      if (!(erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2002")) throw erreur;
    }
  },

  async majVelo(id, champs) {
    const donnees: Prisma.BikeUpdateInput = {};
    if (champs.statut !== undefined) donnees.status = champs.statut;
    if (champs.gamme !== undefined) donnees.tier = champs.gamme;
    if (Object.keys(donnees).length === 0) return this.trouverVeloParId(id);

    const bike = await client().bike.update({
      where: { id },
      data: donnees,
      include: {
        reviews: { where: { isPublished: true }, select: { rating: true } },
      },
    });
    return versVelo(bike);
  },

  async listerClients() {
    // Seulement les clients qui ont payé au moins une fois (décision 27).
    const customers = await client().customer.findMany({
      where: { bookings: { some: reservationVisible() } },
      orderBy: { createdAt: "desc" },
    });
    return customers.map(versClient);
  },

  /* ------------------------------------------------ Parrainage partenaires */

  async verifierCodeParrainage(code, montantXof) {
    const normalise = normaliserCode(code);
    const ligne = await client().promoCode.findUnique({
      where: { code: normalise },
      include: {
        partner: { select: { id: true, name: true, isActive: true } },
      },
    });
    // Un partenariat désactivé retire toute valeur à ses codes.
    const utilisable =
      ligne && ligne.partner.isActive ? versCodeParrainage(ligne) : null;
    return verifierCode(utilisable, montantXof);
  },

  async listerPartenaires(options) {
    const partners = await client().partner.findMany({
      where: options?.inclureInactifs ? {} : { isActive: true },
      orderBy: { name: "asc" },
    });
    return partners.map(versPartenaire);
  },

  async creerPartenaire(champs) {
    const partner = await client().partner.create({
      data: {
        name: champs.nom.trim(),
        contact: champs.contact?.trim() || null,
        notes: champs.notes?.trim() || null,
      },
    });
    return versPartenaire(partner);
  },

  async majPartenaire(id, champs) {
    const partner = await client()
      .partner.update({
        where: { id },
        data: {
          ...(champs.actif !== undefined ? { isActive: champs.actif } : {}),
        },
      })
      .catch(() => null);
    return partner ? versPartenaire(partner) : null;
  },

  async listerCodesParrainage() {
    const codes = await client().promoCode.findMany({
      include: { partner: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    return codes.map(versCodeParrainage);
  },

  async creerCodeParrainage(champs) {
    const code = await client().promoCode.create({
      data: {
        code: normaliserCode(champs.code),
        partnerId: champs.partenaireId,
        // Colonnes historiques : la valeur ne sert plus à calculer, les
        // taux sont des constantes (cf. src/lib/parrainage.ts). On y écrit
        // le taux du jour pour que la base reste lisible telle quelle.
        kind: "POURCENTAGE",
        value: Math.round(TAUX_REDUCTION_CLIENT * 100),
        startsAt: champs.debuteLe ? new Date(champs.debuteLe) : null,
        endsAt: champs.finitLe ? new Date(`${champs.finitLe}T23:59:59`) : null,
        maxUses: champs.utilisationsMax ?? null,
      },
      include: { partner: { select: { id: true, name: true } } },
    });
    return versCodeParrainage(code);
  },

  async majCodeParrainage(code, champs) {
    const ligne = await client()
      .promoCode.update({
        where: { code: normaliserCode(code) },
        data: {
          ...(champs.actif !== undefined ? { isActive: champs.actif } : {}),
        },
        include: { partner: { select: { id: true, name: true } } },
      })
      .catch(() => null);
    return ligne ? versCodeParrainage(ligne) : null;
  },

  async lireOuverture() {
    try {
      const [creneaux, jours] = await Promise.all([
        client().creneauReglage.findMany(),
        client().jourFerme.findMany({ orderBy: [{ date: "asc" }, { formule: "asc" }] }),
      ]);
      return {
        creneaux: Object.fromEntries(creneaux.map((c) => [c.code, c.actif])),
        joursFermes: jours.map(versJourFerme),
      };
    } catch (erreur) {
      // Tables pas encore créées (P2021) : la réservation reste ouverte
      // selon les valeurs par défaut. Faire tomber tout le tunnel parce
      // qu'un réglage facultatif manque serait bien pire.
      if (codePrisma(erreur) === "P2021") {
        console.error("[ouverture] tables absentes : valeurs par défaut appliquées.");
        return { creneaux: {}, joursFermes: [] };
      }
      throw erreur;
    }
  },

  async reglerCreneau(code, actif) {
    await client().creneauReglage.upsert({
      where: { code },
      create: { code, actif },
      update: { actif },
    });
  },

  async fermerJour({ date, formule, motif }) {
    const jour = await client().jourFerme.upsert({
      where: { date_formule: { date: new Date(`${date}T00:00:00Z`), formule } },
      create: { date: new Date(`${date}T00:00:00Z`), formule, motif: motif || null },
      update: { motif: motif || null },
    });
    return versJourFerme(jour);
  },

  async rouvrirJour(id) {
    return client()
      .jourFerme.delete({ where: { id } })
      .then(() => true)
      .catch(() => false);
  },

  async supprimerPartenaire(id) {
    const partner = await client().partner.findUnique({
      where: { id },
      select: { _count: { select: { promoCodes: true } } },
    });
    if (!partner) return { supprime: false };

    const parEtat = await client().promoUsage.groupBy({
      by: ["status"],
      where: { promo: { partnerId: id } },
      _count: true,
    });
    const nombre = (etat: string) => parEtat.find((g) => g.status === etat)?._count ?? 0;
    if (nombre("VALIDE") > 0) return { supprime: false, raison: "commissions" as const };
    if (nombre("EN_ATTENTE") > 0) return { supprime: false, raison: "en-attente" as const };

    // La cascade du schéma emporte les codes et leurs utilisations
    // annulées, qui n'engagent plus personne.
    const supprime = await client()
      .partner.delete({ where: { id } })
      .then(() => true)
      .catch(() => false);
    return { supprime, codes: partner._count.promoCodes };
  },

  async supprimerCodeParrainage(code) {
    const normalise = normaliserCode(code);
    const utilisations = await client().promoUsage.count({
      where: { promoCode: normalise },
    });
    // Effacer un code déjà utilisé effacerait en cascade ses utilisations,
    // et donc la seule trace de ce que le partenaire a apporté.
    if (utilisations > 0)
      return { supprime: false, raison: "deja-utilise" as const };

    const supprime = await client()
      .promoCode.delete({ where: { code: normalise } })
      .then(() => true)
      .catch(() => false);
    return { supprime };
  },

  async statistiquesPartenaires() {
    const partners = await client().partner.findMany({
      orderBy: { name: "asc" },
      include: {
        promoCodes: {
          select: {
            code: true,
            usages: {
              // Seuls les usages validés comptent : un code appliqué sur
              // une réservation jamais payée ne rapporte rien au
              // partenaire, et ne doit pas gonfler son tableau.
              where: { status: "VALIDE" },
              select: {
                discountXof: true,
                commissionXof: true,
                createdAt: true,
                booking: { select: { totalXof: true, status: true } },
              },
            },
          },
        },
      },
    });

    return partners.map((partner) => {
      const utilisations = partner.promoCodes.flatMap((code) => code.usages);
      // Les réservations annulées ne comptent pas : le partenaire n'a pas
      // apporté un client qui s'est décommandé.
      const retenues = utilisations.filter(
        (usage) => usage.booking.status !== "ANNULEE",
      );
      const derniere = utilisations
        .map((usage) => usage.createdAt.toISOString())
        .sort()
        .at(-1);

      return {
        partenaire: versPartenaire(partner),
        codes: partner.promoCodes.map((code) => code.code),
        utilisations: retenues.length,
        reductionsAccordeesXof: retenues.reduce(
          (total, usage) => total + usage.discountXof,
          0,
        ),
        chiffreAffairesXof: retenues.reduce(
          (total, usage) => total + usage.booking.totalXof,
          0,
        ),
        commissionDueXof: retenues.reduce(
          (total, usage) => total + usage.commissionXof,
          0,
        ),
        derniereUtilisation: derniere,
      };
    });
  },

  /* ------------------------------------------------------- Avis clients */

  async enregistrerAvis(entree) {
    const booking = await client().booking.findUnique({
      where: { reference: entree.reference.toUpperCase() },
      include: {
        customer: true,
        items: {
          include: { bike: { select: { id: true, name: true } } },
          take: 1,
        },
        review: true,
      },
    });
    // On ne note que ce qu'on a vécu : la sortie doit être terminée.
    if (!booking || booking.status !== "TERMINEE") return null;

    const ligne = booking.items[0];
    if (!ligne) return null;

    // `upsert` plutôt que `create` : un second envoi corrige le premier.
    // Il repasse en relecture, puisque le texte a changé.
    const review = await client().review.upsert({
      where: { bookingId: booking.id },
      create: {
        bookingId: booking.id,
        bikeId: ligne.bikeId,
        customerId: booking.customerId,
        rating: entree.note,
        title: entree.titre ?? null,
        comment: entree.commentaire ?? null,
      },
      update: {
        rating: entree.note,
        title: entree.titre ?? null,
        comment: entree.commentaire ?? null,
        isPublished: false,
      },
    });

    return versAvis(
      review,
      booking.reference,
      auteurDeLaReservation(booking),
      ligne.bike.name,
    );
  },

  async trouverAvisParReference(reference) {
    const booking = await client().booking.findUnique({
      where: { reference: reference.toUpperCase() },
      include: {
        customer: true,
        items: { include: { bike: { select: { name: true } } }, take: 1 },
        review: true,
      },
    });
    if (!booking?.review) return null;
    return versAvis(
      booking.review,
      booking.reference,
      auteurDeLaReservation(booking),
      booking.items[0]?.bike.name ?? "",
    );
  },

  async listerAvis(filtre) {
    const reviews = await client().review.findMany({
      where: {
        ...(filtre?.publiesSeulement ? { isPublished: true } : {}),
        ...(filtre?.veloId ? { bikeId: filtre.veloId } : {}),
      },
      include: {
        customer: true,
        booking: { select: { reference: true, contactFirstName: true, contactLastName: true } },
        bike: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return reviews.map((review) =>
      versAvis(
        review,
        review.booking.reference,
        auteurDeLaReservation({ ...review.booking, customer: review.customer }),
        review.bike.name,
      ),
    );
  },

  async publierAvis(id, publie) {
    const review = await client()
      .review.update({
        where: { id },
        data: { isPublished: publie },
        include: {
          customer: true,
          booking: { select: { reference: true, contactFirstName: true, contactLastName: true } },
          bike: { select: { name: true } },
        },
      })
      .catch(() => null);
    if (!review) return null;
    return versAvis(
      review,
      review.booking.reference,
      auteurDeLaReservation({ ...review.booking, customer: review.customer }),
      review.bike.name,
    );
  },

  async enregistrerMessageContact(message): Promise<MessageContact> {
    const enregistre = await client().contactMessage.create({
      data: {
        name: message.nom,
        email: message.email,
        subject: message.sujet,
        message: message.message,
      },
    });
    return {
      id: enregistre.id,
      nom: enregistre.name,
      email: enregistre.email,
      sujet: enregistre.subject,
      message: enregistre.message,
      creeLe: enregistre.createdAt.toISOString(),
      traiteLe: enregistre.handledAt?.toISOString(),
    };
  },

  async listerMessagesContact(): Promise<MessageContact[]> {
    const messages = await client().contactMessage.findMany({
      orderBy: { createdAt: "desc" },
    });
    return messages.map((message) => ({
      id: message.id,
      nom: message.name,
      email: message.email,
      sujet: message.subject,
      message: message.message,
      creeLe: message.createdAt.toISOString(),
      traiteLe: message.handledAt?.toISOString(),
    }));
  },

  /* ------------------------------------------ Offres de groupe : administration */

  async listerIndisponibilites(options) {
    const where: Prisma.IndisponibiliteVeloWhereInput = {};
    if (options?.depuis || options?.jusqua) {
      where.date = {
        ...(options.depuis ? { gte: new Date(`${options.depuis}T00:00:00Z`) } : {}),
        ...(options.jusqua ? { lte: new Date(`${options.jusqua}T00:00:00Z`) } : {}),
      };
    }
    if (options?.veloId) where.bikeId = options.veloId;
    const lignes = await client().indisponibiliteVelo.findMany({
      where,
      include: { bike: { select: { name: true } } },
      orderBy: { date: "asc" },
    });
    // Même ordre qu'en démonstration : par jour, puis par nom de vélo.
    return lignes
      .map(versIndisponibilite)
      .sort((a, b) => a.date.localeCompare(b.date) || a.veloNom.localeCompare(b.veloNom, "fr"));
  },

  async ajouterIndisponibilite({ veloId, date, motif, par }) {
    const jour = new Date(`${date}T00:00:00Z`);
    const motifNettoye = motif?.trim() || null;
    // La déclaration et sa ligne de journal ensemble, ou rien.
    return client().$transaction(
      async (tx) => {
        const bike = await tx.bike.findUnique({ where: { id: veloId }, select: { name: true } });
        if (!bike) return null;
        const deja = await tx.indisponibiliteVelo.findUnique({
          where: { bikeId_date: { bikeId: veloId, date: jour } },
          select: { id: true },
        });
        const ligne = await tx.indisponibiliteVelo.upsert({
          where: { bikeId_date: { bikeId: veloId, date: jour } },
          create: { bikeId: veloId, date: jour, motif: motifNettoye, creePar: par },
          update: { motif: motifNettoye },
          include: { bike: { select: { name: true } } },
        });
        await tx.journalEvenement.create({
          data: {
            type: "indisponibilite-ajoutee",
            details: { veloId, veloNom: bike.name, date, motif: motifNettoye, dejaDeclare: Boolean(deja) },
            auteur: par,
          },
        });
        return versIndisponibilite(ligne);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async retirerIndisponibilite(id, par) {
    return client().$transaction(
      async (tx) => {
        const ligne = await tx.indisponibiliteVelo.findUnique({
          where: { id },
          include: { bike: { select: { name: true } } },
        });
        if (!ligne) return false;
        // Sous condition : deux clics simultanés n'écrivent qu'une ligne au journal.
        const { count } = await tx.indisponibiliteVelo.deleteMany({ where: { id } });
        if (count === 0) return false;
        await tx.journalEvenement.create({
          data: {
            type: "indisponibilite-retiree",
            details: { veloId: ligne.bikeId, veloNom: ligne.bike.name, date: versISO(ligne.date), motif: ligne.motif },
            auteur: par,
          },
        });
        return true;
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async journaliser(evenement) {
    const ligne = await client().journalEvenement.create({
      data: {
        type: evenement.type,
        reference: evenement.reference ?? null,
        details: (evenement.details ?? {}) as Prisma.InputJsonObject,
        auteur: evenement.auteur,
      },
    });
    return versEvenement(ligne);
  },

  async listerJournal(filtre) {
    const where: Prisma.JournalEvenementWhereInput = {};
    if (filtre?.type) where.type = filtre.type;
    const reference = filtre?.reference?.trim();
    if (reference) where.reference = { equals: reference, mode: "insensitive" };
    const depuis = filtre?.depuis ? new Date(filtre.depuis) : null;
    if (depuis && !Number.isNaN(depuis.getTime())) where.createdAt = { gte: depuis };
    const lignes = await client().journalEvenement.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limiteJournal(filtre),
    });
    return lignes.map(versEvenement);
  },

  async creerRemboursement({ reference, montantXof, motif, par, cleIdempotence }) {
    const motifNettoye = motif.trim();
    const cle = cleIdempotence?.trim() || undefined;
    try {
      return await client().$transaction(
        async (tx) => {
          const booking = await tx.booking.findUnique({
            where: { reference: reference.toUpperCase() },
            select: { id: true, reference: true },
          });
          if (!booking) return null;
          // La même demande deux fois (un webhook rejoué) : la première,
          // qu'elle soit encore à faire ou déjà faite (`memeRemboursement`,
          // la même règle qu'en démonstration). En isolation sérialisable,
          // deux demandes simultanées ne passent pas toutes les deux :
          // PostgreSQL en annule une (P2034), qui, rejouée, trouve l'autre.
          const demande = { reservationId: booking.id, montantXof, motif: motifNettoye, cleIdempotence: cle };
          const candidats = await tx.remboursement.findMany({
            where: {
              OR: [
                { bookingId: booking.id, montantXof, motif: motifNettoye },
                ...(cle ? [{ cleIdempotence: cle }] : []),
              ],
            },
            include: inclusionRemboursement,
            orderBy: { createdAt: "asc" },
          });
          const existant = candidats.find((ligne) =>
            memeRemboursement(
              { reservationId: ligne.bookingId, montantXof: ligne.montantXof, motif: ligne.motif, cleIdempotence: ligne.cleIdempotence },
              demande,
            ),
          );
          if (existant) return versRemboursement(existant);
          const cree = await tx.remboursement.create({
            data: { bookingId: booking.id, montantXof, motif: motifNettoye, cleIdempotence: cle ?? null },
            include: inclusionRemboursement,
          });
          await tx.journalEvenement.create({
            data: {
              type: "remboursement-cree",
              reference: booking.reference,
              details: { remboursementId: cree.id, montantXof, motif: motifNettoye },
              auteur: par ?? "site",
            },
          });
          return versRemboursement(cree);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: DELAI_ATTENTE_MS,
          timeout: DELAI_TRANSACTION_MS,
        },
      );
    } catch (erreur) {
      // La même clé écrite au même instant par une autre demande : l'index
      // unique a refusé celle-ci, rien n'a été écrit. La première.
      if (
        cle &&
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === "P2002" &&
        String(erreur.meta?.target ?? "").includes("cleIdempotence")
      ) {
        const existant = await client().remboursement.findUnique({
          where: { cleIdempotence: cle },
          include: inclusionRemboursement,
        });
        if (existant) return versRemboursement(existant);
      }
      throw erreur;
    }
  },

  async listerRemboursements(filtre) {
    const lire = (statut: StatutRemboursement) =>
      client().remboursement.findMany({
        where: { statut },
        include: inclusionRemboursement,
        // À faire : le plus ancien d'abord, c'est le plus pressé. Faits : le
        // plus récent d'abord.
        orderBy: statut === "a_faire" ? { createdAt: "asc" } : [{ faitLe: "desc" }, { createdAt: "desc" }],
        ...(filtre?.limite ? { take: Math.max(1, Math.floor(filtre.limite)) } : {}),
      });
    const lignes = filtre?.statut
      ? await lire(filtre.statut)
      : (await Promise.all([lire("a_faire"), lire("fait")])).flat();
    const resultat = lignes.map(versRemboursement);
    return filtre?.limite ? resultat.slice(0, Math.max(1, Math.floor(filtre.limite))) : resultat;
  },

  async marquerRemboursementFait(id, par) {
    return client().$transaction(
      async (tx) => {
        // Sous condition : seul l'appel qui trouve encore « à faire » le note.
        const { count } = await tx.remboursement.updateMany({
          where: { id, statut: "a_faire" },
          data: { statut: "fait", faitPar: par, faitLe: new Date() },
        });
        if (count === 0) return null;
        const ligne = await tx.remboursement.findUniqueOrThrow({ where: { id }, include: inclusionRemboursement });
        await tx.journalEvenement.create({
          data: {
            type: "remboursement-fait",
            reference: ligne.booking.reference,
            details: { remboursementId: ligne.id, montantXof: ligne.montantXof, motif: ligne.motif },
            auteur: par,
          },
        });
        return versRemboursement(ligne);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  /* ------------------------- Offres de groupe : preuves de réduction (lot 5b) */

  async creerPreuve(champs) {
    const donnees = {
      typeMime: champs.typeMime,
      tailleOctets: champs.tailleOctets,
      email: champs.email.trim().toLowerCase(),
      telephone: champs.telephone.trim(),
    };
    const octets = champs.octets;
    if (!octets) {
      const ligne = await client().preuveReduction.create({
        data: { ...donnees, fichierCle: champs.fichierCle ?? null },
      });
      return versPreuve(ligne);
    }
    // Le fichier gardé dans la base, avec sa preuve, dans la même
    // transaction : jamais une preuve qui annonce un fichier absent.
    return client().$transaction(
      async (tx) => {
        const creee = await tx.preuveReduction.create({ data: { ...donnees, fichier: { create: { octets: Buffer.from(octets) } } } });
        const ligne = await tx.preuveReduction.update({
          where: { id: creee.id },
          data: { fichierCle: `${PREFIXE_FICHIER_EN_BASE}${creee.id}` },
        });
        return versPreuve(ligne);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async trouverPreuve(id) {
    const ligne = await client().preuveReduction.findUnique({ where: { id } });
    return ligne ? versPreuve(ligne) : null;
  },

  async listerPreuves(filtre) {
    const take = limitePreuves(filtre?.limite);
    // À vérifier : la plus ancienne d'abord. Décidées : la plus récente d'abord.
    const enAttente = () =>
      client().preuveReduction.findMany({ where: { statut: "en_attente" }, orderBy: { createdAt: "asc" }, take });
    const decidees = (statut?: string) =>
      client().preuveReduction.findMany({
        where: statut ? { statut } : { statut: { not: "en_attente" } },
        orderBy: [{ decideLe: "desc" }, { createdAt: "desc" }],
        take,
      });
    const lignes =
      filtre?.statut === "en_attente"
        ? await enAttente()
        : filtre?.statut
          ? await decidees(filtre.statut)
          : (await Promise.all([enAttente(), decidees()])).flat();
    return lignes.slice(0, take).map(versPreuve);
  },

  async lireFichierPreuve(id) {
    const ligne = await client().fichierPreuve.findUnique({ where: { preuveId: id } });
    return ligne ? new Uint8Array(ligne.octets) : null;
  },

  async deciderPreuve(id, decision) {
    const motif = motifDecisionPreuve(decision.motif);
    return client().$transaction(
      async (tx) => {
        // Sous condition : seul l'appel qui la trouve encore « en_attente » décide.
        const { count } = await tx.preuveReduction.updateMany({
          where: { id, statut: "en_attente" },
          data: {
            statut: decision.statut,
            decidePar: decision.par,
            decideLe: new Date(),
            motif: motif ?? null,
            ...(decision.verdict ? { verdict: decision.verdict as Prisma.InputJsonObject } : {}),
          },
        });
        if (count === 0) return null;
        const ligne = await tx.preuveReduction.findUniqueOrThrow({ where: { id } });
        await tx.journalEvenement.create({
          data: {
            type: decision.statut === "validee" ? "preuve-validee" : "preuve-refusee",
            details: { preuveId: id, motif: motif ?? null },
            auteur: decision.par,
          },
        });
        return versPreuve(ligne);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async effacerFichierPreuve(id) {
    return client().$transaction(
      async (tx) => {
        const preuve = await tx.preuveReduction.findUnique({ where: { id } });
        if (!preuve) return null;
        await tx.fichierPreuve.deleteMany({ where: { preuveId: id } });
        if (!preuve.fichierCle) return versPreuve(preuve);
        const ligne = await tx.preuveReduction.update({ where: { id }, data: { fichierCle: null, supprimeLe: new Date() } });
        return versPreuve(ligne);
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async listerFichiersPreuvesAEffacer(avant) {
    const limite = new Date(avant);
    const lignes = await client().preuveReduction.findMany({
      where: {
        fichierCle: { not: null },
        OR: [{ statut: { not: "en_attente" } }, ...(Number.isNaN(limite.getTime()) ? [] : [{ createdAt: { lt: limite } }])],
      },
      orderBy: { createdAt: "asc" },
      take: LIMITE_PREUVES_MAX,
    });
    return lignes.map(versPreuve);
  },

  async compterPreuvesEnAttente() {
    return client().preuveReduction.count({ where: { statut: "en_attente" } });
  },

  async effacerContactsPreuves(refuseesAvant) {
    const limite = new Date(refuseesAvant);
    if (Number.isNaN(limite.getTime())) return 0;
    const avecContact = { OR: [{ email: { not: null } }, { telephone: { not: null } }] };
    // Refusées il y a plus de 30 jours.
    const refusees = await client().preuveReduction.updateMany({
      where: { ...avecContact, statut: "refusee", decideLe: { lt: limite } },
      data: { email: null, telephone: null },
    });
    // Validées et servies : effacées seulement quand leur réservation est
    // payée et garde leur contact (`contactDeCaptureAEffacer`). Une capture
    // validée qui n'a pas servi garde le sien : elle sert encore, une fois.
    const servies = await client().preuveReduction.findMany({
      where: { ...avecContact, statut: "validee", reference: { not: null } },
      select: { id: true, statut: true, reference: true, email: true, telephone: true },
    });
    if (servies.length === 0) return refusees.count;
    const reservations = await client().booking.findMany({
      where: { reference: { in: [...new Set(servies.map((preuve) => (preuve.reference ?? "").toUpperCase()))] } },
      select: { reference: true, status: true, offreDetails: true },
    });
    const parReference = new Map(
      reservations.map((ligne) => {
        const preuveClient = preuveClientDes(ligne.offreDetails);
        return [ligne.reference, { reference: ligne.reference, statut: ligne.status, ...(preuveClient ? { preuveClient } : {}) }] as const;
      }),
    );
    const aEffacer = servies
      .filter((preuve) => contactDeCaptureAEffacer(preuve, parReference.get((preuve.reference ?? "").toUpperCase()) ?? null, refuseesAvant))
      .map((preuve) => preuve.id);
    if (aEffacer.length === 0) return refusees.count;
    // Sous condition : une capture toujours validée.
    const effacees = await client().preuveReduction.updateMany({
      where: { id: { in: aEffacer }, statut: "validee" },
      data: { email: null, telephone: null },
    });
    return refusees.count + effacees.count;
  },

  async purgerCompteursExpires() {
    const { count } = await client().compteurEssais.deleteMany({ where: { expireLe: { lt: new Date() } } });
    return count;
  },

  async listerReservationsRoadTripGroupe(filtre) {
    return lireReservationsRoadTripGroupe(client(), filtre);
  },

  async enregistrerRetard(reference, minutes, par): Promise<ResultatRetard> {
    // Les réglages du moment : la tolérance et le montant par minute.
    const lecture = await lireReglagesOffresAvec(lireParametre);
    return client().$transaction(
      async (tx): Promise<ResultatRetard> => {
        const booking = await tx.booking.findUnique({
          where: { reference: reference.toUpperCase() },
          select: { id: true, reference: true, offer: true, status: true, retardMinutes: true, penaliteRetardXof: true },
        });
        if (!booking) return { ok: false, raison: "introuvable" };
        const refus = refusRetard({ offre: OFFRE_DU_DOMAINE[booking.offer], statut: booking.status });
        if (refus) return { ok: false, raison: refus };
        // Jamais au prix par défaut quand les réglages enregistrés ne se lisent plus.
        if (lecture.source === "illisible") return { ok: false, raison: "reglages" };
        const retenues = Math.max(0, Math.min(RETARD_MAX_MINUTES, Math.floor(minutes)));
        const penalite = penaliteRetardXof(retenues, lecture.reglages);
        // Sous condition, comme le contrôle ci-dessus : une annulation glissée
        // entre les deux ne reçoit pas de pénalité.
        const { count } = await tx.booking.updateMany({
          where: { id: booking.id, status: { in: ["CONFIRMEE", "EN_COURS", "TERMINEE"] } },
          data: { retardMinutes: retenues, penaliteRetardXof: penalite, penaliteSaisiePar: par },
        });
        if (count === 0) return { ok: false, raison: "statut" };
        await tx.journalEvenement.create({
          data: {
            type: "retard",
            reference: booking.reference,
            details: {
              minutes: retenues,
              penaliteXof: penalite,
              toleranceMinutes: lecture.reglages.retard.toleranceMinutes,
              penaliteParMinuteXof: lecture.reglages.retard.penaliteParMinuteXof,
              avant:
                booking.retardMinutes !== null
                  ? { minutes: booking.retardMinutes, penaliteXof: booking.penaliteRetardXof ?? 0 }
                  : null,
            },
            auteur: par,
          },
        });
        const complet = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, include: inclusionReservation });
        return { ok: true, reservation: versReservation(complet) };
      },
      { maxWait: DELAI_ATTENTE_MS, timeout: DELAI_TRANSACTION_MS },
    );
  },

  async reservationsTouchees(depuis) {
    const jour = new Date(`${depuis}T00:00:00Z`);
    const [bookings, bikes, indisponibilites] = await Promise.all([
      client().booking.findMany({
        where: { status: { in: ["CONFIRMEE", "EN_COURS"] }, endDate: { gte: jour } },
        include: inclusionReservation,
        orderBy: [{ startDate: "asc" }, { startHour: "asc" }],
      }),
      client().bike.findMany({ select: { id: true, status: true } }),
      client().indisponibiliteVelo.findMany({
        where: { date: { gte: jour } },
        select: { bikeId: true, date: true, motif: true },
      }),
    ]);
    return reservationsToucheesParmi(
      bookings.map(versReservation),
      new Map(bikes.map((bike) => [bike.id, bike.status])),
      indisponibilites.map((i) => ({ veloId: i.bikeId, date: versISO(i.date), motif: i.motif ?? undefined })),
      depuis,
    );
  },
  /* ------------------------------------------- Offres de groupe (lot 3) */

  async parcDuJour(date): Promise<ParcDuJour> {
    if (!estDateISO(date)) throw new Error("Date attendue au format AAAA-MM-JJ.");
    const parc = await lireParcDuJour(client(), date, await lireDelaiAvantGroupe());
    return {
      date: parc.date,
      velos: parc.velos.map(({ id, nom, gamme }) => ({ id, nom, gamme })),
      occupations: parc.occupations,
    };
  },

  async sortiesDuJour(date, creeesApres) {
    if (!estDateISO(date)) throw new Error("Date attendue au format AAAA-MM-JJ.");
    const lignes = await client().booking.findMany({
      where: sortiesQuiBloquentEnBase(date, creeesApres ? new Date(creeesApres) : undefined),
      select: selectionSortie,
    });
    return lignes
      .map(versSortieReservee)
      .sort((a, b) => a.debutMinute - b.debutMinute || a.finMinute - b.finMinute);
  },

  async sortiesEntre(debut, fin) {
    if (!estDateISO(debut) || !estDateISO(fin)) throw new Error("Date attendue au format AAAA-MM-JJ.");
    const lignes = await avecRepriseConnexion(() =>
      client().booking.findMany({
        where: sortiesQuiBloquentEntre(debut, fin),
        select: { ...selectionSortie, startDate: true, endDate: true },
      }),
    );
    // Une sortie sur plusieurs jours prend ses heures chacun d'eux, comme
    // `sortiesReserveesEntre` en démonstration.
    const resultat: SortieDatee[] = [];
    for (const ligne of lignes) {
      const premier = versISO(ligne.startDate) < debut ? debut : versISO(ligne.startDate);
      const dernier = versISO(ligne.endDate) > fin ? fin : versISO(ligne.endDate);
      for (const date of listerJours(premier, dernier)) resultat.push({ date, ...versSortieReservee(ligne) });
    }
    return resultat.sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.debutMinute - b.debutMinute || a.finMinute - b.finMinute,
    );
  },

  /**
   * Une réservation d'offre de groupe, comme `creerReservation` : une seule
   * transaction sérialisable, rejouée par `avecRepriseConnexion` quand
   * PostgreSQL en annule une (P2034). Deux groupes qui veulent les derniers
   * vélos du même créneau lisent les mêmes lignes ; l'une des deux
   * transactions est annulée, et, rejouée, voit les vélos pris par l'autre :
   * elle lève CapaciteInsuffisanteError au lieu de dépasser le parc.
   *
   * Les heures pleines rangées couvrent les minutes (8 h 15 - 9 h 15 prend
   * 8 h - 10 h) : le code qui ne lit que les heures (location libre, road
   * trip actuel, comptoir) voit le groupe un peu plus large qu'il n'est,
   * jamais plus étroit. Pas de double réservation possible, et un retour en
   * arrière du code reste sans danger.
   */
  async creerReservationGroupe(demande) {
    controlerDemandeGroupe(demande);
    const encaissement = demande.encaissement;
    const creneau = { debutMinute: demande.debutMinute, finMinute: demande.finMinute };
    const { heureDebut, heureFin } = heuresCouvrantes(creneau);
    const depart = heureDeMinutes(demande.debutMinute);
    const retour = heureDeMinutes(demande.finMinute);
    const { sousTotalXof, remiseXof } = montantsDeLaDemandeGroupe(demande);
    // Référence et jeton avant la transaction : rejouée, elle garde les mêmes.
    const reference = genererReference();
    const token = genererToken(reference);
    const jour = new Date(`${demande.date}T00:00:00Z`);
    const email = demande.client.email.trim().toLowerCase();
    const prenom = demande.client.prenom.trim();
    const nom = demande.client.nom.trim();
    const telephone = demande.client.telephone.trim() || undefined;
    // Le délai réglé après le retour d'une location libre, lu avant la transaction.
    const delai = await lireDelaiAvantGroupe();

    const booking = await avecRepriseConnexion(() =>
      client().$transaction(
        async (tx) => {
          // La même vente au comptoir renvoyée (réponse perdue) : reconnue
          // avant de relire le parc, sinon les vélos qu'elle a pris la feraient
          // passer pour un créneau perdu. Le P2002 plus bas couvre deux envois
          // simultanés.
          if (encaissement?.reference) {
            const dejaVendue = await tx.payment.findUnique({
              where: { providerReference: encaissement.reference },
              select: { id: true },
            });
            if (dejaVendue) throw new TransactionDejaUtiliseeError("Cette vente est déjà enregistrée.");
          }

          // Le parc relu ici même, dans la transaction qui écrit : les vélos
          // libres sur tout le créneau, toutes offres confondues.
          const parc = await lireParcDuJour(tx, demande.date, delai);
          const { velos: attribues, libres } = attribuerVelos(parc, creneau, demande.velos);
          if (!attribues) throw new CapaciteInsuffisanteError(libres.total, libres.parGamme);

          // La preuve de réduction du road trip, consommée ici même : validée,
          // et ne retenant pas déjà la réduction d'une autre réservation (une
          // par groupe). La mise à jour est conditionnée sur ce qui vient
          // d'être relu : deux réservations ne la prennent pas toutes les deux.
          let preuveGardee: IdentiteClient | null = null;
          if (demande.preuveId) {
            const preuve = await tx.preuveReduction.findUnique({
              where: { id: demande.preuveId },
              select: { statut: true, reference: true, email: true, telephone: true },
            });
            const liee = preuve?.reference
              ? await tx.booking.findUnique({
                  where: { reference: preuve.reference },
                  select: { status: true, createdAt: true },
                })
              : null;
            // La capture doit être celle de ce client : la réservation porte son numéro ou son email.
            const raison = raisonPreuveInutilisable(
              preuve,
              liee ? { statut: liee.status, creeLe: liee.createdAt.toISOString() } : null,
              Date.now(),
              demande.client,
            );
            if (raison) throw new PreuveReductionInutilisableError(raison);
            // Décision 25 : la réduction des abonnés, une seule fois par
            // client, reconnu au contact de la réservation ou à celui de la
            // capture. Relu ici, dans la transaction qui consomme la preuve :
            // deux réservations simultanées du même client ne la prennent pas
            // toutes les deux (l'une est rejouée, et voit l'autre).
            const identites: IdentiteClient[] = [demande.client, { email: preuve?.email, telephone: preuve?.telephone }];
            const reductions = await lireReservationsRoadTripGroupe(tx, { avecReduction: true });
            if (reductionDejaEue(reductions, identites)) throw new PreuveReductionInutilisableError("deja-eue");
            const { count } = await tx.preuveReduction.updateMany({
              where: { id: demande.preuveId, statut: "validee", reference: preuve?.reference ?? null },
              data: { reference },
            });
            if (count !== 1) throw new PreuveReductionInutilisableError("deja-utilisee");
            // Le contact de la capture reste avec la réservation, dans la même
            // transaction : il reconnaît ce client pour la règle « une
            // réduction par client », même sous un autre contact (décision 25).
            preuveGardee = preuve ? preuveClientAGarder(preuve) : null;
            // Reprise à une demande impayée expirée : celle-ci est annulée ici
            // même, comme les autres demandes impayées expirées de ce client
            // qui portaient la réduction. Leur paiement, s'il arrivait quand
            // même, serait remboursé (chemin « annulée ») au lieu de donner une
            // seconde réduction.
            const expirees = new Set(
              reductions
                .filter((r) => r.statut === "EN_ATTENTE_PAIEMENT" && !reservationRetenue(r) && identites.some((i) => memeClient(i, r)))
                .map((r) => r.reference),
            );
            if (preuve?.reference && liee?.status === "EN_ATTENTE_PAIEMENT") expirees.add(preuve.reference);
            if (expirees.size > 0) {
              await tx.booking.updateMany({
                where: { reference: { in: [...expirees] }, status: "EN_ATTENTE_PAIEMENT" },
                data: { status: "ANNULEE", cancelledAt: new Date() },
              });
            }
          }

          // Le client, comme `creerReservation` : une fiche existante n'est
          // jamais réécrite, le contact saisi reste sur la réservation.
          const customer = await tx.customer.upsert({
            where: { email },
            create: { email, firstName: prenom, lastName: nom, phone: telephone },
            update: {},
          });

          const prixLigne = prixParLigne(sousTotalXof, attribues.length);
          const cree = await tx.booking.create({
            data: {
              reference,
              // En attente du paiement Mobile Money, ou confirmée d'emblée
              // pour une vente au comptoir déjà encaissée.
              status: encaissement ? "CONFIRMEE" : "EN_ATTENTE_PAIEMENT",
              confirmedAt: encaissement ? new Date() : undefined,
              offer: OFFRE_EN_BASE[demande.offre],
              peopleCount: demande.nombrePersonnes,
              customerId: customer.id,
              contactFirstName: prenom,
              contactLastName: nom,
              contactPhone: telephone,
              pickupPointId: attribues[0].pickupPointId,
              startDate: jour,
              endDate: jour,
              days: 1,
              startHour: heureDebut,
              endHour: heureFin,
              // L'horaire exact, que la page de suivi et les emails affichent.
              startTime: depart,
              endTime: retour,
              startMinute: demande.debutMinute,
              endMinute: demande.finMinute,
              offreDetails: {
                ...demande.details,
                ...(preuveGardee ? { preuveClient: preuveGardee } : {}),
              } as Prisma.InputJsonObject,
              subtotalXof: sousTotalXof,
              optionsXof: 0,
              discountXof: remiseXof,
              depositXof: 0,
              totalXof: demande.totalXof,
              accessTokenHash: hacherToken(token),
              notes: demande.message,
              items: {
                create: attribues.map((velo) => ({
                  bikeId: velo.id,
                  startDate: jour,
                  endDate: jour,
                  startHour: heureDebut,
                  endHour: heureFin,
                  startMinute: demande.debutMinute,
                  endMinute: demande.finMinute,
                  unitPriceXof: prixLigne,
                  lineTotalXof: prixLigne,
                })),
              },
              // Une seule ligne de paiement, comme `creerReservation`.
              payments: {
                create: [
                  {
                    provider: demande.moyenPaiement === "ESPECES" ? "ESPECES" : "SASPAY",
                    method: demande.moyenPaiement,
                    status: encaissement ? "REUSSI" : "INITIE",
                    amountXof: demande.totalXof,
                    isDeposit: false,
                    collectedBy: encaissement?.par,
                    providerReference: encaissement?.reference,
                  },
                ],
              },
            },
            include: inclusionReservation,
          });

          // Au journal tout de suite pour une vente au comptoir, déjà payée.
          // Une demande en ligne n'y entre qu'une fois payée (décision 27) :
          // `confirmerPaiement` l'écrit alors.
          if (encaissement) {
            await tx.journalEvenement.create({
              data: {
                type: "reservation-groupe",
                reference,
                details: detailsReservationGroupe(demande, attribues.length, depart, retour) as Prisma.InputJsonObject,
                auteur: auteurAuJournal(encaissement),
              },
            });
          }
          return cree;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: DELAI_ATTENTE_MS,
          timeout: DELAI_TRANSACTION_MS,
        },
      ),
    ).catch((erreur: unknown) => {
      // La même vente au comptoir envoyée deux fois : rien n'a été écrit
      // par cet appel-ci (référence de paiement unique).
      if (
        encaissement?.reference &&
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === "P2002" &&
        String(erreur.meta?.target ?? "").includes("providerReference")
      ) {
        throw new TransactionDejaUtiliseeError("Cette vente est déjà enregistrée.");
      }
      throw erreur;
    });

    return { reservation: versReservation(booking), token };
  },
};

/**
 * Le dépôt réellement exporté : chaque méthode passe par la reprise de
 * connexion.
 *
 * La protection était auparavant posée appel par appel, et six méthodes
 * seulement en bénéficiaient. Les autres laissaient remonter une perte de
 * connexion du pooler, qui est pourtant courante et sans gravité : une
 * vérification de disponibilité s'est ainsi soldée par une erreur 500
 * pendant les tests, alors qu'un simple nouvel essai suffisait.
 *
 * L'envelopper ici règle le problème pour toute méthode présente comme
 * pour toute méthode ajoutée plus tard, sans qu'il faille y penser.
 */
/** Une clé de ParametreAdmin, pour les réglages des produits. */
async function lireParametre(cle: string): Promise<string | null> {
  const ligne = await client().parametreAdmin.findUnique({ where: { cle } });
  return ligne?.valeur ?? null;
}

export const depotPostgres: Depot = Object.fromEntries(
  Object.entries(depotDirect).map(([nom, valeur]) => [
    nom,
    typeof valeur === "function"
      ? (...arguments_: unknown[]) =>
          avecRepriseConnexion(() =>
            (valeur as (...a: unknown[]) => Promise<unknown>).apply(depotDirect, arguments_),
          )
      : valeur,
  ]),
) as Depot;

/** « Vélo de ville N°3 » devient « velo-de-ville-n-3 ». */
function slugifier(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Le nom sous lequel un avis paraît : celui saisi pour la réservation
 * notée, et non celui de la fiche client. La fiche garde le nom de la
 * toute première réservation faite avec cette adresse, qui pouvait être
 * celle de quelqu'un d'autre : l'avis aurait paru sous son nom.
 */
function auteurDeLaReservation(booking: {
  contactFirstName: string | null;
  contactLastName: string | null;
  customer: { firstName: string; lastName: string };
}): { firstName: string; lastName: string } {
  return {
    firstName: booking.contactFirstName ?? booking.customer.firstName,
    lastName: booking.contactLastName ?? booking.customer.lastName,
  };
}

/**
 * Traduit un avis de la base vers le domaine.
 *
 * Le nom de famille est réduit à son initiale : un avis paraît sur le
 * site public, et il n'a pas à y désigner quelqu'un précisément.
 */
function versAvis(
  review: {
    id: string;
    bikeId: string;
    rating: number;
    title: string | null;
    comment: string | null;
    isPublished: boolean;
    createdAt: Date;
  },
  reference: string,
  customer: { firstName: string; lastName: string },
  veloNom: string,
): AvisClient {
  return {
    id: review.id,
    veloId: review.bikeId,
    veloNom,
    reference,
    auteur: `${customer.firstName} ${customer.lastName.slice(0, 1)}.`,
    note: review.rating,
    titre: review.title ?? undefined,
    commentaire: review.comment ?? undefined,
    publie: review.isPublished,
    creeLe: review.createdAt.toISOString(),
  };
}

/** Traduit un partenaire de la base vers le domaine. */
function versPartenaire(partner: {
  id: string;
  name: string;
  contact: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
}): Partenaire {
  return {
    id: partner.id,
    nom: partner.name,
    contact: partner.contact ?? undefined,
    notes: partner.notes ?? undefined,
    actif: partner.isActive,
    creeLe: partner.createdAt.toISOString(),
  };
}

/** Traduit un code de parrainage de la base vers le domaine. */
function versCodeParrainage(ligne: {
  code: string;
  partnerId: string;
  partner?: { id: string; name: string };
  kind: string;
  value: number;
  startsAt: Date | null;
  endsAt: Date | null;
  maxUses: number | null;
  useCount: number;
  isActive: boolean;
  createdAt: Date;
}): CodeParrainage {
  return {
    code: ligne.code,
    partenaireId: ligne.partnerId,
    partenaireNom: ligne.partner?.name ?? "",
    debuteLe: ligne.startsAt?.toISOString(),
    finitLe: ligne.endsAt?.toISOString(),
    utilisationsMax: ligne.maxUses ?? undefined,
    utilisations: ligne.useCount,
    actif: ligne.isActive,
    creeLe: ligne.createdAt.toISOString(),
  };
}

function versJourFerme(jour: {
  id: string;
  date: Date;
  formule: string;
  motif: string | null;
  createdAt: Date;
}): JourFerme {
  return {
    id: jour.id,
    date: jour.date.toISOString().slice(0, 10),
    formule: jour.formule as FormuleFermee,
    motif: jour.motif ?? undefined,
    creeLe: jour.createdAt.toISOString(),
  };
}

/** Traduit un vélo indisponible de la base vers le domaine. */
function versIndisponibilite(ligne: {
  id: string;
  bikeId: string;
  bike: { name: string };
  date: Date;
  motif: string | null;
  creePar: string;
  createdAt: Date;
}): IndisponibiliteVelo {
  return {
    id: ligne.id,
    veloId: ligne.bikeId,
    veloNom: ligne.bike.name,
    date: versISO(ligne.date),
    ...(ligne.motif ? { motif: ligne.motif } : {}),
    creePar: ligne.creePar,
    creeLe: ligne.createdAt.toISOString(),
  };
}

/** Traduit une ligne du journal de la base vers le domaine. */
function versEvenement(ligne: {
  id: string;
  type: string;
  reference: string | null;
  details: Prisma.JsonValue;
  auteur: string;
  createdAt: Date;
}): EvenementJournal {
  const details =
    ligne.details !== null && typeof ligne.details === "object" && !Array.isArray(ligne.details)
      ? (ligne.details as Record<string, unknown>)
      : { valeur: ligne.details };
  return {
    id: ligne.id,
    type: ligne.type,
    ...(ligne.reference ? { reference: ligne.reference } : {}),
    details,
    auteur: ligne.auteur,
    creeLe: ligne.createdAt.toISOString(),
  };
}

/** Traduit une preuve de réduction de la base vers le domaine (lot 5b). */
function versPreuve(ligne: LignePreuve): PreuveReduction {
  const statut = ligne.statut === "validee" || ligne.statut === "refusee" ? ligne.statut : "en_attente";
  const verdict =
    ligne.verdict !== null && typeof ligne.verdict === "object" && !Array.isArray(ligne.verdict)
      ? (ligne.verdict as Record<string, unknown>)
      : undefined;
  return {
    id: ligne.id,
    ...(ligne.reference ? { reference: ligne.reference } : {}),
    ...(ligne.fichierCle ? { fichierCle: ligne.fichierCle } : {}),
    typeMime: ligne.typeMime,
    tailleOctets: ligne.tailleOctets,
    statut,
    ...(verdict ? { verdict } : {}),
    ...(ligne.motif ? { motif: ligne.motif } : {}),
    ...(ligne.decidePar ? { decidePar: ligne.decidePar } : {}),
    ...(ligne.decideLe ? { decideLe: ligne.decideLe.toISOString() } : {}),
    ...(ligne.supprimeLe ? { supprimeLe: ligne.supprimeLe.toISOString() } : {}),
    ...(ligne.email ? { email: ligne.email } : {}),
    ...(ligne.telephone ? { telephone: ligne.telephone } : {}),
    creeLe: ligne.createdAt.toISOString(),
  };
}

/** Traduit un remboursement de la base vers le domaine, avec le contact de la réservation. */
function versRemboursement(ligne: Prisma.RemboursementGetPayload<{ include: typeof inclusionRemboursement }>): Remboursement {
  const booking = ligne.booking;
  const telephone = (booking.contactPhone ?? booking.customer.phone) || undefined;
  return {
    id: ligne.id,
    reservationId: ligne.bookingId,
    reference: booking.reference,
    offre: OFFRE_DU_DOMAINE[booking.offer],
    client: {
      prenom: booking.contactFirstName ?? booking.customer.firstName,
      nom: booking.contactLastName ?? booking.customer.lastName,
      email: booking.customer.email,
      ...(telephone ? { telephone } : {}),
    },
    montantXof: ligne.montantXof,
    motif: ligne.motif,
    statut: ligne.statut === "fait" ? "fait" : "a_faire",
    ...(ligne.faitPar ? { faitPar: ligne.faitPar } : {}),
    ...(ligne.faitLe ? { faitLe: ligne.faitLe.toISOString() } : {}),
    creeLe: ligne.createdAt.toISOString(),
    ...(ligne.cleIdempotence ? { cleIdempotence: ligne.cleIdempotence } : {}),
  };
}
