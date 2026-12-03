/**
 * Les deux offres de Bike Land.
 *
 * Elles ne se distinguent pas par le vélo mais par l'encadrement, et
 * c'est cet encadrement qui commande tout le reste :
 *
 *  - **Road trip** : on roule en groupe, un coordinateur ouvre la route,
 *    remet les vélos et les kits au départ et les récupère à l'arrivée.
 *    Le matériel ne quitte jamais sa garde, d'où l'absence de caution.
 *
 *  - **Location libre** : le client part seul avec le vélo. Le matériel
 *    sort de notre garde, d'où la caution, la pièce d'identité présentée
 *    au départ et l'engagement signé.
 *
 * La tarification journalière a été retirée : la location libre se
 * facture à l'heure, le road trip au forfait.
 */

import {
  creneauOctobreRose,
  formatHoraire,
  OCTOBRE_ROSE,
  texteOffertOctobreRose,
  type SortieOctobreRose,
} from "@/data/octobre-rose";
import { DECALAGE_BENIN_MS } from "@/lib/dates";
import { site } from "@/lib/site";
import type { CodeOffre, CodeOffreGroupe } from "@/lib/types";

export type { CodeOffre, CodeOffreGroupe };

/** L'espace insécable de la typographie française, avant « : ». */
const INSECABLE = String.fromCharCode(0xa0);

/**
 * Les trois gammes de vélos.
 *
 * Le prix dépend désormais de la machine, et non plus seulement de la
 * formule : c'est le modèle de la plaquette tarifaire de Bike Land. Un
 * VTT tout-suspendu à double frein à disque ne se loue pas au prix d'un
 * VTT rigide à sept vitesses, et le client comprend très bien pourquoi.
 */
export type GammeVelo = "CLASSIQUE" | "PREMIUM" | "PRESTIGE";

export const GAMMES: {
  code: GammeVelo;
  nom: string;
  description: string;
  /** Ce qu'on trouve dans la gamme, en quelques mots. */
  machine: string;
  /** À qui elle s'adresse. */
  pourQui: string;
}[] = [
  {
    code: "CLASSIQUE",
    nom: "Classique",
    description:
      "Le parc de tous les jours : du VTT dame au tout-suspendu, de quoi rouler la route des Pêches sans se poser de question.",
    machine: "Du VTT dame au tout-suspendu",
    pourQui: "Une première sortie, une balade, un budget tenu.",
  },
  {
    code: "PREMIUM",
    nom: "Premium",
    description:
      "Des machines de marque (Northpoint, Mongoose, Muddyfox, Raleigh), mieux finies et plus confortables sur la distance.",
    machine: "Marques reconnues, meilleures finitions",
    pourQui: "Rouler plus longtemps, plus confortablement.",
  },
  {
    code: "PRESTIGE",
    nom: "Prestige",
    description:
      "Une seule machine, la plus aboutie du parc : cadre acier haute résistance, double frein à disque, jantes bâton en magnésium.",
    machine: "Acier haute résistance, double disque, jantes bâton",
    pourQui: "La plus belle machine du parc, quand elle est libre.",
  },
];

/**
 * La gamme que les clients prennent le plus : le Premium, d'après
 * l'exploitant. Le site la signale « Le plus pris » partout où les gammes
 * se comparent, et sur chacun de ses vélos au catalogue.
 */
export const GAMME_LA_PLUS_PRISE: GammeVelo = "PREMIUM";

/**
 * Tarif du road trip du samedi et du dimanche, par personne et par gamme, eau comprise.
 *
 * Il se roule en Premium ou en Prestige seulement : le Classique n'y a pas
 * de prix, l'exploitant l'en a retiré (novembre 2026). Le Classique reste
 * en location libre. Le dimanche matin a le même tarif (novembre 2026). Une
 * gamme sans prix ici ne se réserve pas sur ce départ, ni en ligne ni au comptoir.
 */
export const PRIX_ROAD_TRIP_XOF: Partial<Record<GammeVelo, number>> = {
  PREMIUM: 3125,
  PRESTIGE: 3625,
};

/**
 * Tarif de Gbashi bike, le road trip version sport, par personne et par
 * gamme : la séance de sport devant la plage en plus du road trip.
 *
 * Gbashi bike se vend sur commande depuis novembre 2026 (décision de
 * l'exploitant) : il ne se réserve plus en ligne et ne part plus le
 * dimanche, on le commande sur WhatsApp pour le jour qui convient. Ces prix sont donc ceux
 * que l'exploitant annonce, sans frais du paiement en ligne : le comptoir
 * les enregistre tels quels, sans rien en retirer.
 */
export const PRIX_GBASHI_BIKE_XOF: Record<GammeVelo, number> = {
  CLASSIQUE: 3500,
  PREMIUM: 4000,
  PRESTIGE: 4500,
};

/**
 * Padel bike, lancé en novembre 2026 : on pédale ensemble jusqu'au
 * terrain de padel, puis on joue au padel pendant trois heures. Un prix
 * par personne, quel que soit le vélo ; au comptoir, en espèces, sans les
 * frais du paiement en ligne (FRAIS_PAIEMENT_EN_LIGNE_XOF).
 *
 * Il se vend au comptoir, et se réserve en ligne sur sa propre page,
 * /padel-bike, à partir du 20 novembre 2026 (src/data/padel-bike.ts).
 */
export const PRIX_PADEL_BIKE_XOF = 3500;
export const DUREE_PADEL_HEURES = 3;

/**
 * Combien de temps les vélos d'une sortie sur commande sont pris, à partir
 * de l'heure de départ convenue : trois heures pour Gbashi bike (le road
 * trip et la séance de sport) ; quatre pour Padel bike (l'aller, les trois
 * heures de padel, le retour). Le comptoir bloque les vélos sur ce créneau.
 */
export const DUREE_GBASHI_HEURES = 3;
export const DUREE_SORTIE_PADEL_HEURES = 4;

/**
 * Les sorties au jour et à l'heure que choisit le client, pour une durée
 * fixe, à la personne : Gbashi bike, sur commande au comptoir seulement ;
 * Padel bike, au comptoir et en ligne sur sa page (src/data/padel-bike.ts).
 */
export const SORTIES_SUR_COMMANDE = {
  "gbashi-bike": { nom: "Gbashi bike", dureeHeures: DUREE_GBASHI_HEURES, veloChoisi: true },
  "padel-bike": { nom: "Padel bike", dureeHeures: DUREE_SORTIE_PADEL_HEURES, veloChoisi: false },
} as const;
export type CodeSortieSurCommande = keyof typeof SORTIES_SUR_COMMANDE;

/** Cette formule est-elle une sortie au jour et à l'heure choisis (Gbashi bike, Padel bike) ? */
export function estSurCommande(offre: CodeOffre): offre is CodeSortieSurCommande {
  return offre === "gbashi-bike" || offre === "padel-bike";
}

/**
 * Les trois offres de groupe (cahier des charges du 9 novembre 2026), par
 * leur nom. `nom` est celui que voient le client et l'équipe ; `court`
 * tient dans une colonne étroite (export PDF). Leurs prix, horaires et
 * minimums ne sont pas ici : ils se règlent dans l'administration
 * (src/data/reglages-offres.ts) et le moteur de src/lib/offres/ les lit.
 */
export const OFFRES_GROUPE: Record<CodeOffreGroupe, { nom: string; court: string }> = {
  "bike-for-all": { nom: "Bike for All", court: "Bike for All" },
  "road-trip-groupe": { nom: "Road trip en groupe", court: "Road trip groupe" },
  "gbashi-groupe": { nom: "Gbashi Bike sur réservation", court: "Gbashi groupe" },
};

/** Cette formule est-elle l'une des trois offres de groupe ? */
export function estOffreGroupe(offre: CodeOffre): offre is CodeOffreGroupe {
  return offre === "bike-for-all" || offre === "road-trip-groupe" || offre === "gbashi-groupe";
}

/**
 * Le road trip du samedi se fait en groupe : dix personnes au moins par
 * réservation (décision de l'exploitant, novembre 2026), en ligne comme au
 * comptoir. Une personne, un vélo, tous de la gamme choisie : une gamme qui
 * compte moins de dix vélos en état ne le propose donc pas (le Prestige,
 * exemplaire unique). Gbashi bike, sur commande, n'a pas ce minimum.
 */
export const PERSONNES_MIN_ROAD_TRIP = 10;

/**
 * Cocos offertes au retour d'un road trip, par personne : deux, quelle que
 * soit la gamme et le jour (Gbashi bike compris). Décision de l'exploitant
 * (novembre 2026) : le Classique, à une coco, ne roule plus le samedi. Le
 * devis, les pages, la fiche du jour et l'email de l'équipe lisent ce
 * nombre.
 */
export const COCOS_ROAD_TRIP = 2;

/** Caution de la location libre, rendue à la restitution du vélo. */
export const CAUTION_LOCATION_LIBRE_XOF = 5000;

/**
 * Grille horaire de la location libre, par gamme.
 *
 * De une à quatre heures. Au-delà, il n'y a pas de tarif public, c'est
 * un cas à traiter au téléphone, pas à deviner.
 *
 * Chaque palier porte les 125 F destinés à couvrir les frais de
 * l'agrégateur, exactement comme le road trip : la plaquette annonce
 * 1 000 F l'heure en Classique, le site affiche 1 125 F. Sans cela, le
 * road trip aurait été le seul à porter ces frais, et la location libre
 * les aurait pris sur la marge.
 *
 * Le forfait de quatre heures reste le plus avantageux de chaque ligne.
 */
export const GRILLE_HORAIRE: Record<GammeVelo, { heures: number; prixXof: number }[]> = {
  CLASSIQUE: [
    { heures: 1, prixXof: 1125 },
    { heures: 2, prixXof: 2125 },
    { heures: 3, prixXof: 3125 },
    { heures: 4, prixXof: 3625 },
  ],
  PREMIUM: [
    { heures: 1, prixXof: 1625 },
    { heures: 2, prixXof: 3125 },
    { heures: 3, prixXof: 4625 },
    { heures: 4, prixXof: 5625 },
  ],
  PRESTIGE: [
    { heures: 1, prixXof: 2125 },
    { heures: 2, prixXof: 4125 },
    { heures: 3, prixXof: 6125 },
    { heures: 4, prixXof: 7125 },
  ],
};

export const DUREE_MAX_LOCATION_LIBRE = 4;

/**
 * Les durées que la grille peut proposer, de une à quatre heures. Les prix
 * se règlent dans l'administration (src/data/reglages.ts) : une gamme peut
 * n'en proposer qu'une partie.
 */
export const DUREES_LOCATION_LIBRE: readonly number[] = [1, 2, 3, 4];

/**
 * Les durées que propose une grille réglée, en clair : « de 1 à 4 heures »
 * quand elles se suivent, « 1, 2 ou 4 heures » quand il en manque une au
 * milieu (une case vidée dans les Réglages), « une heure » quand il n'y en a
 * qu'une (la première heure a toujours un prix, `MESSAGE_PRIX_UNE_HEURE`).
 */
export function dureesEnClair(paliers: readonly { heures: number }[]): string {
  const durees = [...new Set(paliers.map((palier) => palier.heures))].sort((a, b) => a - b);
  const premiere = durees[0] ?? 1;
  const derniere = durees[durees.length - 1] ?? 1;
  if (durees.length <= 1) return derniere === 1 ? "une heure" : `${derniere}${INSECABLE}heures`;
  if (durees.every((heures, index) => heures === premiere + index)) {
    return `de ${premiere} à ${derniere}${INSECABLE}heures`;
  }
  return `${durees.slice(0, -1).join(", ")} ou ${derniere}${INSECABLE}heures`;
}

/** Le road trip du samedi le moins cher : celui du Premium, le Classique n'y allant pas. */
export const PRIX_MINIMUM_ROAD_TRIP_XOF = Math.min(...Object.values(PRIX_ROAD_TRIP_XOF));
export const PRIX_MINIMUM_GBASHI_BIKE_XOF = Math.min(...Object.values(PRIX_GBASHI_BIKE_XOF));

/**
 * Prix d'une location libre pour une gamme et une durée, ou `null` hors
 * grille. `grille` : celle réglée dans l'administration ; sans elle, celle
 * d'avant tout réglage.
 */
export function prixLocationLibre(
  gamme: GammeVelo,
  heures: number,
  grille: Record<GammeVelo, readonly { heures: number; prixXof: number }[]> = GRILLE_HORAIRE,
): number | null {
  return grille[gamme].find((palier) => palier.heures === heures)?.prixXof ?? null;
}

/**
 * Le prix d'une heure dans une gamme, celui que le site annonce : « dès
 * 1 125 F l'heure ». Les réglages l'exigent dans chaque gamme
 * (`MESSAGE_PRIX_UNE_HEURE`, src/data/reglages.ts) : jamais le prix de deux
 * heures présenté comme un prix à l'heure.
 */
export function prixEntreeLocation(
  gamme: GammeVelo,
  grille: Record<GammeVelo, readonly { heures: number; prixXof: number }[]> = GRILLE_HORAIRE,
): number {
  const paliers = grille[gamme];
  return (paliers.find((palier) => palier.heures === 1) ?? paliers[0])?.prixXof ?? 0;
}

/** Le prix d'une heure le plus bas, toutes gammes confondues. */
export function prixMinimumLocation(
  grille: Record<GammeVelo, readonly { heures: number; prixXof: number }[]> = GRILLE_HORAIRE,
): number {
  return Math.min(...GAMMES.map((gamme) => prixEntreeLocation(gamme.code, grille)));
}

/**
 * Les frais du paiement en ligne, compris dans chaque tarif du site : par
 * location libre, et par personne en road trip.
 *
 * La plaquette annonce 1 000 F l'heure en Classique et 3 000 F le road
 * trip en Premium ; le site affiche 1 125 F et 3 125 F, ces 125 F couvrant
 * les frais de l'agrégateur Mobile Money. Une vente réglée en espèces au comptoir ne
 * passe pas par lui : elle se fait au prix de la plaquette, sans ces frais.
 * C'est ce que pratique l'exploitant au point de départ.
 */
export const FRAIS_PAIEMENT_EN_LIGNE_XOF = 125;

/**
 * Ce que le client de la location libre doit apporter ou accepter, avec la
 * caution réglée dans l'administration.
 */
export function exigencesLocationLibre(cautionXof: number = CAUTION_LOCATION_LIBRE_XOF): string[] {
  return [
    "Présenter une pièce d'identité (CIP) au départ. Elle vous est rendue au retour du vélo.",
    "Signer l'engagement de restitution, en ligne puis sur place au départ.",
    cautionXof > 0
      ? `Laisser une caution de ${cautionXof.toLocaleString("fr-FR")} FCFA par vélo, rendue à la restitution.`
      : "Aucune caution à laisser au départ.",
  ];
}

/** Ce que le client doit apporter ou accepter, par offre. */
export const EXIGENCES: Record<CodeOffre, string[]> = {
  "road-trip": [
    "Rien à apporter : casque, antivol et kit sont fournis au départ.",
    "Être présent au point de départ quinze minutes avant l'heure.",
  ],
  // La caution d'avant tout réglage ; les pages passent celle du moment
  // (`exigencesLocationLibre`).
  "location-libre": exigencesLocationLibre(),
  // Ce qui vaut pour toutes les sorties de la campagne. Une sortie connue
  // donne en plus ses heures : `exigencesOctobreRose(sortie)`.
  "octobre-rose": exigencesOctobreRose(null),
  "gbashi-bike": [
    "Venir en tenue de sport : à l'arrivée, séance d'exercices et de poids devant la plage.",
    "Être présent au point de départ quinze minutes avant l'heure convenue.",
  ],
  "padel-bike": [
    "Venir en tenue de sport, prêt à pédaler puis à jouer au padel.",
    "Être présent au point de départ quinze minutes avant l'heure convenue.",
  ],
  // Les offres de groupe : les heures, la tolérance de retard et son prix se
  // règlent dans l'administration, le récapitulatif envoyé au client les
  // donne en chiffres.
  "bike-for-all": [
    "Être au point de départ quinze minutes avant l'heure : le groupe part à l'heure.",
    "Rendre les vélos à l'heure prévue : au-delà de la tolérance, chaque minute de retard se paie, pour tout le groupe, en espèces au retour.",
  ],
  "road-trip-groupe": [
    "Rien à apporter : vélos et casques sont fournis au départ.",
    "Être au point de départ quinze minutes avant l'heure : le groupe part à l'heure.",
    "Rendre les vélos à l'heure prévue : au-delà de la tolérance, chaque minute de retard se paie, pour tout le groupe, en espèces au retour.",
  ],
  "gbashi-groupe": [
    "Venir en tenue de sport : à l'arrivée, séance encadrée par des coachs en bord de mer.",
    "Être au point de départ quinze minutes avant l'heure : le groupe part à l'heure.",
    "Rendre les vélos à l'heure prévue : au-delà de la tolérance, chaque minute de retard se paie, pour tout le groupe, en espèces au retour.",
  ],
};

/**
 * Ce que le participant doit savoir d'une sortie Octobre rose : la tenue,
 * l'heure du rassemblement, ce qui est fourni et offert. Sans sortie (une
 * inscription d'une campagne passée), les mêmes consignes, sans les heures.
 */
export function exigencesOctobreRose(sortie: SortieOctobreRose | null): string[] {
  const tenue = sortie?.tenue ?? OCTOBRE_ROSE.sorties[0]?.tenue ?? "Tout le monde en rose";
  return [
    `Dress code${INSECABLE}: ${tenue.charAt(0).toLowerCase()}${tenue.slice(1)}.`,
    sortie
      ? `Être au point de départ à ${formatHoraire(sortie.rassemblement)}, l'heure du rassemblement${INSECABLE}: ` +
        `le groupe part à ${formatHoraire(sortie.depart)}, à l'heure.`
      : `Être au point de départ à l'heure du rassemblement${INSECABLE}: le groupe part à l'heure.`,
    `Rien d'autre à apporter${INSECABLE}: vélo et casque sont fournis, sans caution. ` +
      `Offerts à chacun${INSECABLE}: ${texteOffertOctobreRose()}.`,
  ];
}

export const OFFRES: {
  code: CodeOffre;
  nom: string;
  accroche: string;
  description: string;
  cautionXof: number;
}[] = [
  {
    code: "road-trip",
    nom: "Road trip sur la route des Pêches",
    accroche: "Une sortie en groupe, encadrée",
    description:
      "Un de nos deux circuits, roulé ensemble avec un coordinateur qui ouvre la route. Vélo, casque, antivol, kit de réparation, coco frais et eau compris. Aucune caution.",
    cautionXof: 0,
  },
  {
    code: "location-libre",
    nom: "Location libre",
    accroche: "Le vélo pour vous, à l'heure",
    description:
      "Vous prenez le vélo et vous roulez où vous voulez, à votre rythme. Pièce d'identité et engagement signé demandés au départ.",
    cautionXof: CAUTION_LOCATION_LIBRE_XOF,
  },
];

/**
 * Delai au-dela duquel une reservation jamais payee cesse de bloquer le
 * velo.
 *
 * Sans cela, un panier abandonne immobiliserait un velo indefiniment :
 * la reservation reste EN_ATTENTE_PAIEMENT, donc bloquante, et personne
 * ne peut plus reserver ce velo ce jour-la. Trente minutes laissent le
 * temps d'un paiement Mobile Money, y compris avec une mauvaise
 * connexion.
 */
export const EXPIRATION_PANIER_MINUTES = 30;

/* ------------------------------------------------------------------ Horaires */

/**
 * Les créneaux du road trip.
 *
 * `actifParDefaut` dit si le créneau est proposé tant que personne n'y a
 * touché. L'exploitant ouvre et ferme ensuite chaque créneau depuis le
 * tableau de bord, sans passer par le code.
 *
 * `enLigne` dit si le créneau se réserve en ligne. Il serait faux pour un
 * départ sur commande (Gbashi bike l'a été le dimanche, du 9 novembre 2026
 * jusqu'au retour du road trip ce jour-là). Un tel départ ne se propose ni ne s'accepte
 * en ligne, quel que soit son réglage dans le tableau de bord, et ne paraît
 * jamais « Sold out » : on le commande sur WhatsApp, et le comptoir
 * l'enregistre, à son prix (sans frais du paiement en ligne). Il part
 * quand même : la location libre ne prend pas ses heures (`roadTripsDuJour`).
 *
 * La sortie est encadrée : elle part à heure fixe, en groupe, avec un
 * coordinateur. Il n'y a donc rien à choisir d'autre que le jour, d'où
 * l'absence de calendrier sur cette formule, contrairement à la location
 * libre où le client dispose du vélo comme il l'entend.
 *
 * `jourSemaine` suit la convention de JavaScript : 0 = dimanche, 6 = samedi.
 *
 * `produit` nomme le créneau quand il est vendu sous son propre nom (le
 * dimanche a été Gbashi bike jusqu'au 8 novembre 2026) ; le nom s'affiche à
 * côté du jour, dans l'admin et les emails. Aucun ne l'est aujourd'hui.
 * `prix` dit aussi quelles gammes roulent ce départ : une gamme sans prix
 * n'y va pas. Le samedi et le dimanche se roulent en Premium et en Prestige.
 * `consigne` s'ajoute alors à ce qu'il faut prévoir, dans le formulaire
 * comme dans les emails.
 * `personnesMin` est le plus petit groupe qu'une réservation peut emmener
 * sur ce départ : dix le samedi comme le dimanche (PERSONNES_MIN_ROAD_TRIP).
 */
export const CRENEAUX_ROAD_TRIP = [
  {
    code: "samedi-matin",
    jourSemaine: 6,
    libelle: "Samedi",
    produit: null,
    consigne: null,
    prix: PRIX_ROAD_TRIP_XOF,
    heureDebut: 8,
    heureFin: 11,
    actifParDefaut: true,
    enLigne: true,
    personnesMin: PERSONNES_MIN_ROAD_TRIP,
  },
  {
    // Le road trip du dimanche, comme celui du samedi, depuis que Gbashi
    // bike ne part plus le dimanche (décision de l'exploitant, 9 novembre
    // 2026). Jusqu'au 8 novembre, ce créneau était Gbashi bike
    // (DERNIER_GBASHI_DU_DIMANCHE).
    code: "dimanche-matin",
    jourSemaine: 0,
    libelle: "Dimanche",
    produit: null,
    consigne: null,
    prix: PRIX_ROAD_TRIP_XOF,
    heureDebut: 8,
    heureFin: 11,
    actifParDefaut: true,
    enLigne: true,
    personnesMin: PERSONNES_MIN_ROAD_TRIP,
  },
] as const;

/**
 * Le dernier dimanche où le road trip du dimanche se vendait sous le nom de
 * Gbashi bike : les réservations de ces dimanches-là gardent ce nom dans
 * l'admin, les emails et les exports (`nomDuRoadTrip`).
 */
export const DERNIER_GBASHI_DU_DIMANCHE = "2026-11-08";

/** Le plus petit groupe accepté sur le road trip de ce jour : 10 le samedi et le dimanche. */
export function personnesMinRoadTrip(date: string): number {
  return creneauDuJour(date)?.personnesMin ?? 1;
}

/**
 * Pourquoi ce groupe est trop petit pour le road trip de ce jour, ou
 * `null` s'il convient. Le même texte en ligne, au comptoir et dans le
 * tunnel. `locationLibre` faux (fermée en ligne, sur le site) : la phrase ne
 * renvoie plus vers elle ; le comptoir, qui la vend toujours, garde la sienne.
 */
export function motifGroupeRoadTrip(date: string, nombrePersonnes: number, locationLibre = true): string | null {
  const minimum = personnesMinRoadTrip(date);
  if (nombrePersonnes >= minimum) return null;
  return (
    `Le road trip se fait en groupe de ${minimum} personnes au moins, un vélo par personne.` +
    (locationLibre ? ` À moins de ${minimum}, choisissez la location libre.` : "")
  );
}

/**
 * Ce que le site répond à qui demande en ligne un départ sur commande :
 * « Gbashi bike se commande sur WhatsApp, au +229 01 91 00 22 01 : il ne
 * se réserve plus en ligne. » Le serveur le renvoie, la page de réservation
 * l'affiche. Le numéro est celui que le site public donne partout
 * (`lienWhatsApp`), ses espaces insécables : il ne se coupe pas en fin de
 * ligne.
 */
export function motifDepartSurCommande(creneau: { produit: string | null; libelle: string }): string {
  const nom = creneau.produit ?? `Le road trip du ${creneau.libelle.toLowerCase()}`;
  const numero = site.whatsapp[1].numero.replace(/ /g, INSECABLE);
  return `${nom} se commande sur WhatsApp, au ${numero}${INSECABLE}: il ne se réserve plus en ligne.`;
}

export type CodeCreneau = (typeof CRENEAUX_ROAD_TRIP)[number]["code"];

/** Le créneau encadré qui part ce jour de la semaine, quelle que soit la date. */
export function creneauDuJour(date: string) {
  const jourSemaine = new Date(`${date}T12:00:00Z`).getUTCDay();
  return CRENEAUX_ROAD_TRIP.find((c) => c.jourSemaine === jourSemaine);
}

/** Le prix d'une gamme sur un créneau, `undefined` si elle ne roule pas ce départ. */
function prixSurLeCreneau(creneau: (typeof CRENEAUX_ROAD_TRIP)[number], gamme: GammeVelo): number | undefined {
  const prix: Partial<Record<GammeVelo, number>> = creneau.prix;
  return prix[gamme];
}

/**
 * Le prix par personne d'un road trip, selon la gamme et le jour : chaque
 * départ peut avoir le sien. Sans jour connu, celui du road trip du
 * samedi. `null` quand la gamme ne roule pas ce départ : le Classique.
 */
export function prixRoadTripDu(gamme: GammeVelo, date?: string): number | null {
  const creneau = date ? creneauDuJour(date) : undefined;
  return (creneau ? prixSurLeCreneau(creneau, gamme) : PRIX_ROAD_TRIP_XOF[gamme]) ?? null;
}

/**
 * La gamme roule-t-elle le road trip de ce jour-là ? Sans jour, un départ
 * au moins de la semaine. Le Classique : aucun.
 */
export function roadTripPossible(gamme: GammeVelo, date?: string): boolean {
  if (date) return prixRoadTripDu(gamme, date) !== null;
  return CRENEAUX_ROAD_TRIP.some((creneau) => prixSurLeCreneau(creneau, gamme) !== undefined);
}

/** « Classique », « Premium », « Prestige ». */
export function nomDeGamme(gamme: GammeVelo): string {
  return GAMMES.find((entree) => entree.code === gamme)?.nom ?? gamme;
}

/**
 * Une durée que la grille réglée ne propose pas dans cette gamme, au
 * comptoir : « Pas de prix pour 4 h en Premium : choisissez une autre
 * durée. » Le même texte dans le formulaire et dans la réponse du serveur.
 */
export function messageDureeSansPrix(heures: number, gamme: GammeVelo): string {
  return `Pas de prix pour ${heures}${INSECABLE}h en ${nomDeGamme(gamme)}${INSECABLE}: choisissez une autre durée.`;
}

/** « Premium ou Prestige », « Classique, Premium ou Prestige ». */
function listeOu(noms: string[]): string {
  return noms.length > 1 ? `${noms.slice(0, -1).join(", ")} ou ${noms[noms.length - 1]}` : (noms[0] ?? "");
}

/**
 * Pourquoi cette gamme ne roule pas le road trip de ce jour-là, ou `null`
 * si elle le roule : « Le road trip du samedi se fait en vélo Premium ou
 * Prestige. En Classique, choisissez la location libre. » Le même texte en
 * ligne, au comptoir et dans le
 * tunnel. Sans jour, comme pour le prix : le road trip du samedi.
 * `locationLibre` faux (fermée en ligne, sur le site) : la phrase ne renvoie
 * plus vers elle ; le comptoir, qui la vend toujours, garde la sienne.
 */
export function motifRoadTripGamme(gamme: GammeVelo, date?: string, locationLibre = true): string | null {
  if (prixRoadTripDu(gamme, date) !== null) return null;
  const creneau = (date ? creneauDuJour(date) : undefined) ?? CRENEAUX_ROAD_TRIP[0];
  const roulent = GAMMES.filter((autre) => prixSurLeCreneau(creneau, autre.code) !== undefined).map(
    (autre) => autre.nom,
  );
  const depart = creneau.produit ?? `Le road trip du ${creneau.libelle.toLowerCase()}`;
  // Un départ sur commande reste une piste, dite comme telle : il ne se
  // réserve pas en ligne.
  const ailleurs = CRENEAUX_ROAD_TRIP.filter(
    (autre) => autre.code !== creneau.code && prixSurLeCreneau(autre, gamme) !== undefined,
  ).map(
    (autre) =>
      `${autre.produit ?? "le road trip"} le ${autre.libelle.toLowerCase()}${autre.enLigne ? "" : ", sur commande"}`,
  );
  if (!locationLibre) {
    return (
      `${depart} se fait en vélo ${listeOu(roulent)}.` +
      (ailleurs.length > 0 ? ` En ${nomDeGamme(gamme)}, choisissez ${listeOu(ailleurs)}.` : "")
    );
  }
  return (
    `${depart} se fait en vélo ${listeOu(roulent)}. En ${nomDeGamme(gamme)}, choisissez la location libre` +
    `${ailleurs.length > 0 ? `, ou ${listeOu(ailleurs)}` : ""}.`
  );
}

/** Les gammes qui roulent ce départ, pour les phrases : « Premium ou Prestige » le samedi. */
export function gammesDuDepart(code: CodeCreneau): string {
  const creneau = CRENEAUX_ROAD_TRIP.find((entree) => entree.code === code);
  if (!creneau) return "";
  return listeOu(GAMMES.filter((gamme) => prixSurLeCreneau(creneau, gamme.code) !== undefined).map((gamme) => gamme.nom));
}

/**
 * Les départs en ligne qu'une gamme ne roule pas, dits en une phrase pour
 * les pages de cette gamme : « Le road trip se fait en vélo Premium ou
 * Prestige. » Une gamme qui a le prix mais trop peu de vélos en état pour
 * le groupe minimum (le Prestige) : « Le road trip se fait en groupe de 10
 * personnes au moins, un vélo par personne : la gamme Prestige n'en compte
 * que 2. » `null` quand elle les roule tous.
 */
export function noteDepartsHorsGamme(gamme: GammeVelo, velosEnEtat: number): string | null {
  const phrases = CRENEAUX_ROAD_TRIP.filter((creneau) => creneau.enLigne).flatMap((creneau) => {
    // Sans nom propre, « Le road trip » : la même phrase vaut pour le samedi
    // et le dimanche, et n'est dite qu'une fois.
    const nom = creneau.produit ?? "Le road trip";
    if (prixSurLeCreneau(creneau, gamme) === undefined) {
      const roulent = GAMMES.filter((autre) => prixSurLeCreneau(creneau, autre.code) !== undefined).map(
        (autre) => autre.nom,
      );
      return [`${nom} se fait en vélo ${listeOu(roulent)}.`];
    }
    if (velosEnEtat < creneau.personnesMin) {
      const compte = velosEnEtat > 1 ? `n'en compte que ${velosEnEtat}` : velosEnEtat === 1 ? "n'en compte qu'un" : "n'en a aucun en état";
      return [
        `${nom} se fait en groupe de ${creneau.personnesMin} personnes au moins, un vélo par personne : ` +
          `la gamme ${nomDeGamme(gamme)} ${compte}.`,
      ];
    }
    return [];
  });
  return phrases.length > 0 ? [...new Set(phrases)].join(" ") : null;
}

/**
 * Les départs en ligne qu'une gamme peut proposer : elle y a un prix, et
 * assez de vélos en état pour le groupe minimum du départ. Un départ sur
 * commande (`enLigne` faux) n'y figure pas.
 */
function creneauxEnLigneDe(gamme: GammeVelo, velosEnEtat: number) {
  return CRENEAUX_ROAD_TRIP.filter(
    (creneau) =>
      creneau.enLigne && prixSurLeCreneau(creneau, gamme) !== undefined && velosEnEtat >= creneau.personnesMin,
  );
}

/**
 * Le road trip en ligne le moins cher pour cette gamme, quel que soit le
 * jour : « dès … ». Un départ sur commande (`enLigne` faux) n'y compte pas,
 * ni un départ dont la gamme n'a pas assez de vélos pour le groupe minimum.
 */
export function prixRoadTripMinimum(gamme: GammeVelo, velosEnEtat: number): number | null {
  const prix = creneauxEnLigneDe(gamme, velosEnEtat)
    .map((creneau) => prixSurLeCreneau(creneau, gamme))
    .filter((montant): montant is number => montant !== undefined);
  return prix.length > 0 ? Math.min(...prix) : null;
}

/**
 * La sortie encadrée qu'une gamme réserve en ligne, telle que les pages
 * l'annoncent : le road trip quand elle roule celui du samedi, sinon le
 * seul départ en ligne qu'elle roule, sous son nom. `null` si elle n'en
 * roule aucun : le Classique, qui n'a pas le prix du road trip ; le
 * Prestige, deux vélos pour un groupe de dix au moins. Ils gardent la
 * location libre.
 *
 * `velosEnEtat` : les vélos de la gamme en état de rouler. Une personne,
 * un vélo : il en faut au moins autant que le groupe minimum du départ.
 *
 *  - `nom` : en tête de ligne, « Road trip » ;
 *  - `nomDansLaPhrase` : « road trip » ;
 *  - `avantPrix` : « dès » quand plusieurs départs ont chacun leur prix,
 *    « le samedi à » quand un seul départ, à prix unique ;
 *  - `prixMinimum` : le prix par personne le plus bas ;
 *  - `groupeMin` : le plus petit groupe accepté, 10 le samedi.
 *
 * Ainsi : « road trip le samedi à 3 125 FCFA », en groupe de 10 au moins.
 */
export function sortieEncadreeDe(gamme: GammeVelo, velosEnEtat: number): {
  nom: string;
  nomDansLaPhrase: string;
  avantPrix: string;
  prixMinimum: number;
  groupeMin: number;
} | null {
  const creneaux = creneauxEnLigneDe(gamme, velosEnEtat);
  const prixMinimum = prixRoadTripMinimum(gamme, velosEnEtat);
  if (creneaux.length === 0 || prixMinimum === null) return null;
  const roadTrip = creneaux.some((creneau) => !creneau.produit);
  const nom = roadTrip ? "Road trip" : creneaux.map((creneau) => creneau.produit).join(" ou ");
  return {
    nom,
    nomDansLaPhrase: roadTrip ? "road trip" : nom,
    avantPrix: creneaux.length === 1 ? `le ${creneaux[0].libelle.toLowerCase()} à` : "dès",
    prixMinimum,
    groupeMin: Math.min(...creneaux.map((creneau) => creneau.personnesMin)),
  };
}

/** Les vélos d'une gamme en état de rouler : ni retirés, ni à l'atelier. */
export function velosEnEtatDe<T extends { gamme: GammeVelo; statut: string }>(gamme: GammeVelo, parc: T[]): number {
  return parc.filter((velo) => velo.gamme === gamme && velo.statut !== "RETIRE" && velo.statut !== "MAINTENANCE").length;
}

/** Le créneau encadré d'un départ : le jour de la semaine et l'heure suffisent. */
export function creneauDuDepart(date: string, heureDebut: number) {
  const creneau = creneauDuJour(date);
  return creneau?.heureDebut === heureDebut ? creneau : undefined;
}

/** Durée d'une sortie encadrée, déduite du créneau lui-même. */
export const DUREE_ROAD_TRIP_HEURES =
  CRENEAUX_ROAD_TRIP[0].heureFin - CRENEAUX_ROAD_TRIP[0].heureDebut;

/**
 * Les heures de la location libre en ligne, avant tout réglage : départs de
 * 8 h à 20 h du lundi au vendredi, dès 7 h le samedi et le dimanche
 * (demande de l'exploitant du 29 novembre 2026), le vélo rendu à 22 h au
 * plus tard, comme au comptoir. À 20 h, on part donc pour une ou deux
 * heures ; à 19 h, pour trois au plus. Le week-end, une sortie en groupe
 * réservée prend ses heures (`motifHoraireLocation`).
 */
export const OUVERTURE_HEURE = 8;
/** Le premier départ en ligne le samedi et le dimanche. */
export const OUVERTURE_WEEKEND_HEURE = 7;
export const FERMETURE_HEURE = 22;
/** Le dernier départ proposé en ligne. */
export const DERNIER_DEPART_HEURE = 20;

/**
 * Les heures de la location libre en ligne : le premier départ, en semaine
 * et le week-end, le dernier départ, et le retour au plus tard. L'exploitant
 * les règle dans l'administration (src/data/reglages.ts) ; le serveur passe
 * celles du moment, les pages celles qu'elles ont reçues du serveur.
 */
export interface HorairesLocationLibre {
  /** Le premier départ du lundi au vendredi, en heure pleine. */
  premierDepartSemaine: number;
  /** Le premier départ le samedi et le dimanche. */
  premierDepartWeekend: number;
  dernierDepart: number;
  /** L'heure où le vélo rentre au plus tard. */
  retourAuPlusTard: number;
}

export const HORAIRES_LOCATION_LIBRE_PAR_DEFAUT: HorairesLocationLibre = {
  premierDepartSemaine: OUVERTURE_HEURE,
  premierDepartWeekend: OUVERTURE_WEEKEND_HEURE,
  dernierDepart: DERNIER_DEPART_HEURE,
  retourAuPlusTard: FERMETURE_HEURE,
};

/** Ce jour tombe-t-il un samedi ou un dimanche ? */
export function estWeekend(date: string): boolean {
  const jour = new Date(`${date}T12:00:00Z`).getUTCDay();
  return jour === 0 || jour === 6;
}

/**
 * Le premier départ en ligne ce jour-là : celui du week-end le samedi et le
 * dimanche, celui de la semaine les autres jours. Sans jour connu, celui de
 * la semaine, le plus prudent.
 */
export function premierDepartDuJour(date: string | undefined, horaires: HorairesLocationLibre): number {
  return date && estWeekend(date) ? horaires.premierDepartWeekend : horaires.premierDepartSemaine;
}

/**
 * Le code de la location libre en ligne dans les réglages d'ouverture
 * (CreneauReglage). Ouverte tant que l'exploitant ne l'a pas fermée.
 * L'interrupteur du tableau de bord et la page Réglages des produits règlent
 * ce même code : les deux montrent et changent un seul état. Fermée, le site
 * ne la propose plus et refuse les demandes ; le comptoir la vend toujours.
 */
export const CODE_LOCATION_LIBRE = "location-libre-en-ligne";

/** Ce que le site répond quand la location libre en ligne est fermée. */
export const MESSAGE_LOCATION_LIBRE_FERMEE =
  "La location libre est fermée pour le moment. Découvrez nos sorties en groupe.";

/** Le titre des encarts qui le disent, et la phrase qui le suit sans le répéter. */
export const TITRE_LOCATION_LIBRE_FERMEE = "Location libre fermée pour le moment";
export const SUITE_LOCATION_LIBRE_FERMEE = "En attendant son retour, découvrez nos sorties en groupe.";

/**
 * Une sortie en groupe réservée, telle que la location libre en ligne la
 * voit : sa formule et ses heures, en minutes depuis minuit. Le serveur les
 * lit dans la base (`sortiesDuJour`) ; les pages les reçoivent de lui.
 */
export interface SortieReservee {
  offre: CodeOffre;
  debutMinute: number;
  finMinute: number;
}

/**
 * Les sorties dont une réservation prend ses heures à la location libre en
 * ligne : le road trip, par gamme ou en groupe, et Gbashi bike, sur commande
 * ou en groupe. Elles comptent confirmées, en cours, ou en attente d'un
 * paiement qui n'a pas expiré.
 */
export const SORTIES_QUI_BLOQUENT_LA_LOCATION: readonly CodeOffre[] = [
  "road-trip",
  "road-trip-groupe",
  "gbashi-bike",
  "gbashi-groupe",
];

/** Une réservation de cette formule prend-elle ses heures à la location libre en ligne ? */
export function bloqueLaLocationLibre(offre: CodeOffre): boolean {
  return SORTIES_QUI_BLOQUENT_LA_LOCATION.includes(offre);
}

/** « 8 h », « 8 h 15 » : une heure en minutes depuis minuit. */
function heureMinuteEnClair(minutes: number): string {
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste ? `${heures} h ${String(reste).padStart(2, "0")}` : `${heures} h`;
}

/**
 * Les heures prises ce jour-là par les sorties réservées, fusionnées quand
 * elles se touchent : 8 h - 12 h et 7 h - 11 h donnent 7 h - 12 h. Pour le
 * dire au client en une phrase, dans l'ordre de la journée.
 */
export function plagesDesSorties(
  sorties: readonly { debutMinute: number; finMinute: number }[],
): { debutMinute: number; finMinute: number }[] {
  const triees = [...sorties].sort((a, b) => a.debutMinute - b.debutMinute);
  const plages: { debutMinute: number; finMinute: number }[] = [];
  for (const sortie of triees) {
    const derniere = plages[plages.length - 1];
    if (derniere && sortie.debutMinute <= derniere.finMinute) {
      derniere.finMinute = Math.max(derniere.finMinute, sortie.finMinute);
    } else {
      plages.push({ debutMinute: sortie.debutMinute, finMinute: sortie.finMinute });
    }
  }
  return plages;
}

/** « de 8 h à 12 h », « de 7 h à 9 h et de 15 h à 18 h » : les heures des sorties du jour. */
export function plagesEnClair(sorties: readonly { debutMinute: number; finMinute: number }[]): string {
  const morceaux = plagesDesSorties(sorties).map(
    (plage) => `de ${heureMinuteEnClair(plage.debutMinute)} à ${heureMinuteEnClair(plage.finMinute)}`,
  );
  return morceaux.length > 1 ? `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}` : (morceaux[0] ?? "");
}

/**
 * Pourquoi cette location libre empiète sur une sortie en groupe réservée ce
 * jour-là, ou `null` si elle n'empiète sur aucune. Les heures se comparent à
 * la minute : une sortie de 8 h à 12 h laisse partir à 7 h pour une heure, et
 * à 12 h. Le serveur la revérifie dans la transaction qui écrit.
 */
export function motifSortieReservee(
  heureDebut: number,
  dureeHeures: number,
  sorties: readonly SortieReservee[],
): string | null {
  const debutMinute = heureDebut * 60;
  const finMinute = (heureDebut + dureeHeures) * 60;
  const enConflit = sorties.filter((sortie) => debutMinute < sortie.finMinute && finMinute > sortie.debutMinute);
  if (enConflit.length === 0) return null;
  return (
    `Ce jour-là, ${plagesEnClair(enConflit)}, nos vélos partent en sortie avec un groupe${INSECABLE}: ` +
    `la location libre ne peut pas empiéter sur ces heures. Choisissez un départ avant ou après.`
  );
}

/**
 * Pourquoi ce départ sort des heures de la location libre en ligne ce
 * jour-là, ou `null` s'il y entre : pas avant le premier départ du jour
 * (7 h le week-end, 8 h en semaine), pas après le dernier (20 h), le vélo
 * rentré à l'heure du retour (22 h).
 */
export function motifBornesLocation(
  date: string | undefined,
  heureDebut: number,
  dureeHeures: number,
  horaires: HorairesLocationLibre = HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
): string | null {
  const premier = premierDepartDuJour(date, horaires);
  if (
    heureDebut >= premier &&
    heureDebut <= horaires.dernierDepart &&
    heureDebut + dureeHeures <= horaires.retourAuPlusTard
  ) {
    return null;
  }
  return (
    `Cette heure de départ n'est pas proposée${INSECABLE}: ${date ? "ce jour-là, " : ""}départs de ` +
    `${formatHeure(premier)} à ${formatHeure(horaires.dernierDepart)}, vélo rendu à ` +
    `${formatHeure(horaires.retourAuPlusTard)} au plus tard.`
  );
}

/**
 * Les heures de la location libre vendue au comptoir, en espèces.
 *
 * Plus larges qu'en ligne : au comptoir, l'exploitant tape lui-même l'heure
 * de départ qu'il veut, à l'heure pleine, dès minuit, le vélo rentré à 22 h
 * au plus tard, ou à l'heure du retour réglée pour la location libre si elle
 * est plus tardive (`retourComptoirLocation`). En ligne, les départs vont de
 * 8 h (7 h le week-end) à 20 h (HORAIRES_LOCATION_LIBRE_PAR_DEFAUT), avec le
 * même retour à 22 h. Le comptoir n'est soumis ni à l'interrupteur de la
 * location libre en ligne, ni aux sorties réservées.
 */
export const OUVERTURE_COMPTOIR_HEURE = 0;
export const FERMETURE_COMPTOIR_HEURE = 22;

/**
 * La dernière heure pleine que les réglages de la location libre acceptent :
 * 23 h. Le vélo ne rentre jamais plus tard, en ligne comme au comptoir.
 */
export const DERNIERE_HEURE_REGLABLE = 23;

/**
 * L'heure où rentre au plus tard une location libre vendue au comptoir :
 * 22 h, ou le retour réglé pour la location libre en ligne s'il est plus
 * tardif (23 h au plus). Le comptoir n'est jamais plus strict que le site.
 */
export function retourComptoirLocation(horaires: Pick<HorairesLocationLibre, "retourAuPlusTard">): number {
  return Math.max(FERMETURE_COMPTOIR_HEURE, horaires.retourAuPlusTard);
}

/**
 * Ce qu'il faut savoir d'un jour pour proposer ses heures de location
 * libre : les heures réglées, et les sorties en groupe déjà réservées ce
 * jour-là. Sans elles, les heures par défaut et aucune sortie.
 */
export interface ContexteHoraires {
  horaires?: HorairesLocationLibre;
  sorties?: readonly SortieReservee[];
}

/**
 * Heures de départ proposées pour une durée donnée, et pour un jour
 * quand on le connaît.
 *
 * On ne propose que les départs du premier départ du jour (7 h le week-end,
 * 8 h en semaine) au dernier (20 h) dont le retour tombe à 22 h au plus
 * tard : inutile d'offrir 20 h pour quatre heures de location, le client ne
 * pourrait pas rendre le vélo.
 *
 * Le jour connu, les règles de `motifHoraireLocation` s'ajoutent : pas de
 * location libre pendant une sortie en groupe réservée ce jour-là ni
 * pendant une sortie Octobre rose, ni sur une heure déjà passée le jour même.
 */
export function heuresDepartPossibles(
  dureeHeures: number,
  date?: string,
  maintenant: Date | number = new Date(),
  contexte: ContexteHoraires = {},
): number[] {
  const horaires = contexte.horaires ?? HORAIRES_LOCATION_LIBRE_PAR_DEFAUT;
  const heures: number[] = [];
  for (
    let h = premierDepartDuJour(date, horaires);
    h <= horaires.dernierDepart && h + dureeHeures <= horaires.retourAuPlusTard;
    h += 1
  ) {
    if (date && motifHoraireLocation(date, h, dureeHeures, maintenant, contexte.sorties)) continue;
    heures.push(h);
  }
  return heures;
}

/**
 * Les road trips qui partent ce jour-là, d'après le calendrier : 8 h - 11 h
 * le samedi et le dimanche.
 *
 * Ce calendrier ne bloque plus la location libre : seule une sortie
 * réellement réservée prend ses heures (`motifHoraireLocation`). Il sert
 * encore à vérifier qu'une sortie Octobre rose ne tombe pas sur un départ,
 * et au comptoir, pour prévenir.
 */
export function roadTripsDuJour(date: string) {
  const jourSemaine = new Date(`${date}T12:00:00Z`).getUTCDay();
  return CRENEAUX_ROAD_TRIP.filter((creneau) => creneau.jourSemaine === jourSemaine);
}

/**
 * Pourquoi ce départ n'est pas proposé en location libre, ou `null` s'il
 * l'est. Le tunnel s'en sert pour n'afficher que les bonnes heures, le
 * serveur pour refuser les autres.
 *
 *  - Une sortie en groupe réservée ce jour-là (road trip, Gbashi bike) prend
 *    ses heures, celles de la réservation : aucune location libre ne peut
 *    y empiéter. Sans réservation, le matin du week-end reste ouvert, dès
 *    7 h (demande de l'exploitant du 29 novembre 2026). `sorties` vient du
 *    serveur, qui les lit dans la base (`sortiesDuJour`).
 *  - Le jour d'une sortie Octobre rose, de même pendant la sortie, du
 *    rassemblement au retour des vélos (voir `creneauOctobreRose`) : de
 *    16 h à 18 h ce jour-là. Les autres heures et les autres jours restent
 *    ouverts.
 *  - Le jour même, seules les heures à venir restent : à 15 h, un départ
 *    à 9 h n'a plus de sens, et le client l'aurait payé pour rien.
 *
 * Les heures du jour (premier et dernier départ, retour) se vérifient à
 * part, avec `motifBornesLocation`.
 */
export function motifHoraireLocation(
  date: string,
  heureDebut: number,
  dureeHeures: number,
  maintenant: Date | number = new Date(),
  sorties: readonly SortieReservee[] = [],
): string | null {
  const pendantUneSortie = motifSortieReservee(heureDebut, dureeHeures, sorties);
  if (pendantUneSortie) return pendantUneSortie;
  // Chaque sortie bloque son seul jour : toutes sont parcourues, ouvrir un
  // jour de plus ne demande rien d'autre que de l'ajouter à la liste.
  const sortie = OCTOBRE_ROSE.sorties.find((candidate) => {
    const creneau = creneauOctobreRose(candidate);
    return (
      creneau.date === date &&
      heureDebut < creneau.heureFin &&
      heureDebut + dureeHeures > creneau.heureDebut
    );
  });
  if (sortie) {
    const creneau = creneauOctobreRose(sortie);
    return (
      `Ce jour-là, de ${formatHeure(creneau.heureDebut)} à ${formatHeure(creneau.heureFin)}, ` +
      `les vélos sont à la sortie Octobre rose (départ ${formatHoraire(sortie.depart)})${INSECABLE}: ` +
      `la location libre ne peut pas empiéter sur ces heures.`
    );
  }
  const ici = heureAuBenin(new Date(maintenant));
  // La date se compare au jour du Bénin : réservée de nuit, juste après
  // minuit, une location de la veille passerait sinon pour celle du jour.
  if (date < ici.date) {
    return "Cette date est déjà passée. Choisissez un autre jour.";
  }
  if (date === ici.date && heureDebut <= ici.heure) {
    return "Cette heure de départ est déjà passée. Choisissez un départ plus tard dans la journée, ou un autre jour.";
  }
  return null;
}

/**
 * Ces heures tombent-elles, ce jour-là, sur un départ du calendrier (le road
 * trip du week-end) ou sur une sortie Octobre rose ? Pour une sortie qui ne
 * doit pas croiser ces départs, réservés ou non (Padel bike) : sa règle n'a
 * pas changé avec celle de la location libre.
 */
export function croiseUnDepartDuCalendrier(date: string, heureDebut: number, dureeHeures: number): boolean {
  const heureFin = heureDebut + dureeHeures;
  const roadTrip = roadTripsDuJour(date).some((creneau) => heureDebut < creneau.heureFin && heureFin > creneau.heureDebut);
  // L'instant zéro : seule la sortie Octobre rose compte ici.
  return roadTrip || motifHoraireLocation(date, heureDebut, dureeHeures, 0) !== null;
}

/**
 * Ce départ est-il déjà passé, à l'heure du Bénin ? Le jour même, l'heure
 * qui a commencé l'est aussi. Le tunnel s'en sert pour retirer, minute après
 * minute, les heures que le serveur lui a données.
 */
export function departDejaPasse(date: string, heure: number, maintenant: Date | number = new Date()): boolean {
  const ici = heureAuBenin(new Date(maintenant));
  return date < ici.date || (date === ici.date && heure <= ici.heure);
}

/**
 * Les heures de location libre en ligne d'un jour, telles que le serveur les
 * donne au tunnel : pour chaque durée, les départs possibles, et de quoi
 * expliquer les autres (les heures du jour, les sorties réservées).
 */
export interface HeuresLocationDuJour {
  date: string;
  /** La location libre se réserve en ligne ce jour-là : ni fermée, ni le jour complet. */
  ouverte: boolean;
  /**
   * Pourquoi elle ne l'est pas, quand `ouverte` est faux : la location libre
   * en ligne est fermée depuis le tableau de bord, tous les jours (vrai), ou
   * seulement ce jour-là, complet (faux). Le tunnel ne dit pas la même chose.
   */
  fermeeEnLigne: boolean;
  premierDepart: number;
  dernierDepart: number;
  retourAuPlusTard: number;
  /** Les heures prises par les sorties en groupe réservées, fusionnées, en minutes. */
  sorties: { debutMinute: number; finMinute: number }[];
  /** Les départs possibles pour chaque durée, la durée en heures pour clé. */
  parDuree: Record<string, number[]>;
}

/** Les heures de location libre d'un jour, pour ces durées, d'après les heures réglées et les sorties réservées. */
export function heuresLocationDuJour(
  date: string,
  durees: readonly number[],
  contexte: {
    horaires: HorairesLocationLibre;
    sorties: readonly SortieReservee[];
    ouverte: boolean;
    /** Fermée en ligne depuis le tableau de bord, tous les jours. */
    fermeeEnLigne?: boolean;
  },
  maintenant: Date | number = new Date(),
): HeuresLocationDuJour {
  return {
    date,
    ouverte: contexte.ouverte,
    fermeeEnLigne: contexte.fermeeEnLigne ?? false,
    premierDepart: premierDepartDuJour(date, contexte.horaires),
    dernierDepart: contexte.horaires.dernierDepart,
    retourAuPlusTard: contexte.horaires.retourAuPlusTard,
    sorties: plagesDesSorties(contexte.sorties),
    parDuree: Object.fromEntries(
      durees.map((duree) => [
        String(duree),
        contexte.ouverte ? heuresDepartPossibles(duree, date, maintenant, contexte) : [],
      ]),
    ),
  };
}

/** « 8 h » ou « 14 h », les minutes ne servent à rien ici. */
export function formatHeure(heure: number): string {
  return `${heure} h`;
}

/**
 * Les horaires du point de départ, en clair, tirés des réglages de la
 * location libre (demande du responsable, 29 novembre 2026) : « Du lundi au
 * vendredi 8 h - 22 h, samedi et dimanche dès 7 h ». Un même premier départ
 * toute la semaine donne « Tous les jours, 8 h - 22 h ».
 */
export function horairesEnClair(horaires: HorairesLocationLibre): string {
  const heure = (h: number) => `${h}${INSECABLE}h`;
  const retour = heure(horaires.retourAuPlusTard);
  // « 8 h - 22 h » d'un seul tenant : le gluon (U+2060) interdit la coupure
  // que le tiret autorise juste après lui.
  const plage = (debut: number) => `${heure(debut)}${INSECABLE}-\u2060${INSECABLE}${retour}`;
  if (horaires.premierDepartSemaine === horaires.premierDepartWeekend) {
    return `Tous les jours, ${plage(horaires.premierDepartSemaine)}`;
  }
  return (
    `Du lundi au vendredi ${plage(horaires.premierDepartSemaine)}, ` +
    `samedi et dimanche dès ${heure(horaires.premierDepartWeekend)}`
  );
}

/**
 * Prochaine date correspondant à un jour de la semaine, au format ISO.
 *
 * Le créneau du jour même n'est proposé que s'il n'a pas encore commencé :
 * réserver un départ à 8 h alors qu'il est 10 h n'aurait aucun sens.
 */
export function prochaineDatePour(
  jourSemaine: number,
  heureDebut: number,
  maintenant = new Date(),
): string {
  // Le jour et l'heure se lisent au Bénin, pas sur l'horloge du serveur,
  // qui tourne en UTC : à 8 h 30 à Cotonou, il n'est que 7 h 30 pour lui,
  // et le départ de 8 h, déjà parti, aurait encore été proposé.
  const ici = heureAuBenin(maintenant);
  let ecart = (jourSemaine - ici.jourSemaine + 7) % 7;
  if (ecart === 0 && ici.heure >= heureDebut) ecart = 7;
  const date = new Date(Date.parse(`${ici.date}T00:00:00Z`) + ecart * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/* ------------------------------------------------- L'heure du Bénin */

/*
 * Toute règle qui dépend de l'heure, la fermeture des réservations le soir
 * comme le départ du road trip, se lit à l'heure de Cotonou, sans quoi
 * elle se déclencherait une heure trop tard. Le décalage est défini dans
 * src/lib/dates.ts.
 */

/** La date, l'heure et le jour de la semaine qu'il est à Cotonou. */
export function heureAuBenin(maintenant = new Date()) {
  const ici = new Date(maintenant.getTime() + DECALAGE_BENIN_MS);
  return {
    date: ici.toISOString().slice(0, 10),
    heure: ici.getUTCHours(),
    minute: ici.getUTCMinutes(),
    /** 0 = dimanche, 6 = samedi. */
    jourSemaine: ici.getUTCDay(),
  };
}

/* ----------------------------------- Les heures de réservation en ligne */

/**
 * La réservation en ligne du road trip est ouverte de 8 h à 22 h, heure
 * du Bénin.
 *
 * À partir de 22 h, plus aucun road trip ne se réserve, jusqu'au
 * lendemain 8 h. Avec la clôture de chaque départ la veille à 22 h (voir
 * `clotureRoadTrip`), l'équipe n'a jamais à découvrir au réveil une
 * sortie réservée dans la nuit pour le matin même, sans avoir pu préparer
 * les vélos, les cocos ni le coordinateur.
 *
 * La location libre, elle, se réserve à toute heure, la nuit comprise :
 * le client choisit son vélo et son heure, et seules les heures à venir
 * lui sont proposées. Rien n'est donc à préparer en urgence.
 *
 * La règle est appliquée par le serveur, qui refuse un road trip hors de
 * ces heures : masquer le bouton ne suffirait pas, une page restée
 * ouverte ou un appel direct passeraient outre. Le site, lui, prévient
 * avant qu'on remplisse quoi que ce soit.
 *
 * Seules les nouvelles réservations sont concernées. Un client qui a
 * réservé à 21 h 50 peut terminer son paiement après 22 h : son vélo est
 * déjà retenu, et le lui refuser n'aurait aucun sens.
 */
export const OUVERTURE_RESERVATIONS_HEURE = 8;
export const FERMETURE_RESERVATIONS_HEURE = 22;

/** La réservation en ligne du road trip est-elle ouverte en ce moment ? */
export function reservationsOuvertes(maintenant = new Date()): boolean {
  const { heure } = heureAuBenin(maintenant);
  return heure >= OUVERTURE_RESERVATIONS_HEURE && heure < FERMETURE_RESERVATIONS_HEURE;
}

/** Quand la réservation rouvre, en toutes lettres : « demain à 8 h ». */
export function reouvertureReservations(maintenant = new Date()): string {
  const { heure } = heureAuBenin(maintenant);
  const quand = heure >= FERMETURE_RESERVATIONS_HEURE ? "demain" : "ce matin";
  return `${quand} à ${formatHeure(OUVERTURE_RESERVATIONS_HEURE)}`;
}

/** Ce qu'il faut savoir des réglages pour proposer les départs. */
export interface OuvertureCreneaux {
  /** Codes des créneaux ouverts. */
  creneauxActifs: ReadonlySet<string>;
  joursFermes: readonly { date: string; formule: string }[];
}

/**
 * Les réglages quand personne n'y a touché. Un départ sur commande n'est
 * jamais ouvert en ligne ; la location libre en ligne l'est.
 */
export const OUVERTURE_PAR_DEFAUT: OuvertureCreneaux = {
  creneauxActifs: new Set([
    ...CRENEAUX_ROAD_TRIP.filter((c) => c.enLigne && c.actifParDefaut).map((c) => c.code),
    CODE_LOCATION_LIBRE,
  ]),
  joursFermes: [],
};

/** La location libre se réserve-t-elle en ligne ? Ouverte tant que l'exploitant ne l'a pas fermée. */
export function locationLibreEnLigne(ouverture: OuvertureCreneaux): boolean {
  return ouverture.creneauxActifs.has(CODE_LOCATION_LIBRE);
}

/**
 * Quand la réservation d'un départ de road trip se ferme : la veille à
 * 22 h, heure du Bénin. Le road trip du samedi se ferme le vendredi à
 * 22 h, celui du dimanche le samedi à 22 h, et ainsi chaque semaine,
 * sans que personne ait à y toucher. Rendu en millisecondes UTC, prêt à
 * comparer avec l'heure courante.
 *
 * L'équipe prépare la sortie la veille au soir : les vélos, les cocos,
 * le coordinateur. Une réservation prise dans la nuit pour le matin même
 * arriverait trop tard pour être préparée. Passé la veille 22 h, le site
 * propose le même départ la semaine suivante.
 */
export function clotureRoadTrip(dateDepart: string): number {
  const minuit = Date.parse(`${dateDepart}T00:00:00Z`);
  return minuit - 86_400_000 + FERMETURE_RESERVATIONS_HEURE * 3_600_000 - DECALAGE_BENIN_MS;
}

/** Ce jour est-il fermé à cette formule ? */
export function estJourFerme(
  joursFermes: OuvertureCreneaux["joursFermes"],
  date: string,
  formule: "road-trip" | "location-libre",
): boolean {
  return joursFermes.some((j) => j.date === date && (j.formule === formule || j.formule === "toutes"));
}

/**
 * Les départs de road trip à proposer : un par créneau ouvert, à la
 * prochaine date qui n'est ni fermée, ni close parce que sa veille 22 h
 * est passée.
 *
 * Un samedi complet ne fait pas disparaître le road trip du site : on
 * propose le samedi suivant. On cherche jusqu'à douze semaines, au-delà
 * de quoi le créneau n'est simplement pas proposé.
 *
 * Un départ sur commande (`enLigne` faux) n'est jamais proposé, même si un
 * réglage l'ouvrait : il ne se réserve pas en ligne.
 */
export function creneauxDisponibles(
  maintenant = new Date(),
  ouverture: OuvertureCreneaux = OUVERTURE_PAR_DEFAUT,
) {
  return CRENEAUX_ROAD_TRIP.filter(
    (creneau) => creneau.enLigne && ouverture.creneauxActifs.has(creneau.code),
  ).flatMap(
    (creneau) => {
      let date = prochaineDatePour(creneau.jourSemaine, creneau.heureDebut, maintenant);
      for (let semaine = 0; semaine < 12; semaine += 1) {
        const encoreOuvert = maintenant.getTime() < clotureRoadTrip(date);
        if (encoreOuvert && !estJourFerme(ouverture.joursFermes, date, "road-trip")) {
          return [{ ...creneau, date }];
        }
        date = new Date(Date.parse(`${date}T00:00:00Z`) + 7 * 86_400_000)
          .toISOString()
          .slice(0, 10);
      }
      return [];
    },
  );
}

/**
 * Les départs que l'exploitant a fermés, affichés « Sold out » plutôt que
 * de disparaître du site.
 *
 * Pour chaque créneau, son prochain départ encore dans les délais (avant
 * la veille 22 h), s'il est fermé : le créneau entier depuis le tableau de
 * bord, ou ce jour-là seulement. Fermer, c'est dire que c'est complet ; le
 * client voit la sortie, pleine, au lieu de la croire supprimée. Le
 * suivant, s'il est ouvert, reste proposé par `creneauxDisponibles`.
 *
 * Un départ dont la réservation est close (la veille 22 h passée) n'y
 * figure pas : il n'est pas complet, il est parti. Un départ sur commande
 * (`enLigne` faux) non plus : il n'est pas complet, il se commande sur
 * WhatsApp.
 */
export function departsComplets(
  maintenant = new Date(),
  ouverture: OuvertureCreneaux = OUVERTURE_PAR_DEFAUT,
) {
  return CRENEAUX_ROAD_TRIP.filter((creneau) => creneau.enLigne).flatMap((creneau) => {
    let date = prochaineDatePour(creneau.jourSemaine, creneau.heureDebut, maintenant);
    if (maintenant.getTime() >= clotureRoadTrip(date)) {
      date = new Date(Date.parse(`${date}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    }
    const ferme =
      !ouverture.creneauxActifs.has(creneau.code) ||
      estJourFerme(ouverture.joursFermes, date, "road-trip");
    return ferme ? [{ ...creneau, date }] : [];
  });
}

/**
 * Ce panier a-t-il dépassé son délai de paiement ?
 *
 * Écrit ici, au plus près du délai, et non recopié dans chaque appelant :
 * la page de suivi et la confirmation de paiement doivent répondre
 * exactement la même chose, sans quoi l'une proposerait de payer un vélo
 * que l'autre considère déjà reparti.
 */
export function panierExpire(creeLe: string, maintenant = Date.now()): boolean {
  return maintenant - new Date(creeLe).getTime() > EXPIRATION_PANIER_MINUTES * 60_000;
}
