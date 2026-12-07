/**
 * Les réglages des produits, que l'exploitant change lui-même depuis
 * l'administration (page « Réglages des produits »), sans passer par le
 * code : l'heure, les jours, le prix, la durée, le nombre de personnes, la
 * date d'ouverture, le délai de réservation (demande de l'exploitant,
 * 9 novembre 2026).
 *
 * Ce module ne fait que décrire : les valeurs par défaut, celles d'avant
 * tout réglage, et ce qu'un réglage peut valoir (schémas zod). Les réglages
 * enregistrés sont rangés en JSON dans la table ParametreAdmin, un produit
 * par clé, et lus côté serveur (src/lib/reglages.ts) ; les pages et les
 * formulaires les reçoivent du serveur.
 *
 * Padel bike en a le premier. Les autres produits suivront le même modèle :
 * une interface, des valeurs par défaut, un schéma, une clé.
 */

import { z } from "zod";

import {
  CAUTION_LOCATION_LIBRE_XOF,
  DERNIERE_HEURE_REGLABLE,
  DUREE_PADEL_HEURES,
  DUREES_LOCATION_LIBRE,
  GRILLE_HORAIRE,
  HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
  PRIX_PADEL_BIKE_XOF,
  type GammeVelo,
  type HorairesLocationLibre,
} from "@/data/offres";
import { estDateISOValide, type DateISO } from "@/lib/dates";

/** L'espace insécable, avant « : » dans les messages. */
const INSECABLE = String.fromCharCode(0xa0);

/* ------------------------------------------------------------ Horaires */

/** « 18:30 » : une heure de la journée, à la minute. */
export type HeureMinute = string;

const FORMAT_HEURE = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** Les minutes depuis minuit : « 18:30 » vaut 1110. */
export function minutesDe(horaire: HeureMinute): number {
  const [heures, minutes] = horaire.split(":").map(Number);
  return heures * 60 + minutes;
}

/** « 18 h 30 », « 18 h » : une heure telle qu'on l'écrit. */
export function formatHeureMinute(horaire: HeureMinute): string {
  const [heures, minutes] = horaire.split(":").map(Number);
  const insecable = String.fromCharCode(0xa0);
  return minutes
    ? `${heures}${insecable}h${insecable}${String(minutes).padStart(2, "0")}`
    : `${heures}${insecable}h`;
}

/** « 3 h », « 1 h 30 » : une durée en heures, à la demi-heure. */
export function formatDureeHeures(heures: number): string {
  const insecable = String.fromCharCode(0xa0);
  const entieres = Math.floor(heures);
  const minutes = Math.round((heures - entieres) * 60);
  return minutes ? `${entieres}${insecable}h${insecable}${minutes}` : `${entieres}${insecable}h`;
}

/** Les noms des jours, 0 = dimanche. */
export const NOMS_JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"] as const;

/**
 * Les jours de départ en toutes lettres : « tous les jours », « du lundi
 * au vendredi », « le samedi et le dimanche », « le mardi, le jeudi et le
 * samedi ».
 */
export function joursEnClair(jours: readonly number[]): string {
  const tries = [...new Set(jours)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (tries.length === 7) return "tous les jours";
  const cle = tries.join(",");
  if (cle === "1,2,3,4,5") return "du lundi au vendredi";
  if (cle === "1,2,3,4,5,6") return "du lundi au samedi";
  const noms = tries.map((jour) => `le ${NOMS_JOURS[jour]}`);
  return noms.length > 1 ? `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}` : (noms[0] ?? "aucun jour");
}

/**
 * Ce qui est programmé, en clair : les jours de chaque semaine, les dates
 * ajoutées une à une, les deux, ou rien encore. « le samedi et le
 * dimanche », « aux dates programmées », « le samedi, et à d'autres dates
 * programmées », « aucun départ programmé pour le moment ». Quand le client
 * choisit aussi son jour, tous les jours se réservent : « tous les jours,
 * au choix du client ».
 */
export function programmeEnClair(programme: {
  jours: readonly number[];
  dates: readonly string[];
  jourAuChoix?: boolean;
}): string {
  if (programme.jourAuChoix) return "tous les jours, au choix du client";
  if (programme.jours.length === 0) {
    return programme.dates.length > 0 ? "aux dates programmées" : "aucun départ programmé pour le moment";
  }
  const jours = joursEnClair(programme.jours);
  return programme.dates.length > 0 ? `${jours}, et à d'autres dates programmées` : jours;
}

/* ---------------------------------------------------------- Padel bike */

export interface ReglagesPadel {
  /**
   * Le prix par personne en ligne, quel que soit le vélo. Au comptoir, en
   * espèces, les frais du paiement en ligne s'en retirent
   * (`FRAIS_PAIEMENT_EN_LIGNE_XOF`).
   */
  prixXof: number;
  /** L'heure du départ à vélo. */
  depart: HeureMinute;
  /**
   * L'heure où les vélos rentrent. Ils sont retenus de l'heure pleine du
   * départ à l'heure pleine qui suit le retour : de 18 h à 23 h pour une
   * sortie de 18 h 30 à 22 h 30.
   */
  retour: HeureMinute;
  /** Combien d'heures de padel, pour le dire au client. */
  dureePadelHeures: number;
  /**
   * Les jours de départ de chaque semaine, 0 = dimanche … 6 = samedi.
   * Aucun : la sortie ne part qu'aux dates programmées une à une.
   */
  jours: number[];
  /**
   * Les dates de départ programmées une à une depuis l'administration, en
   * plus des jours de chaque semaine. Padel bike part certains jours
   * seulement, que l'équipe programme elle-même (décision de l'exploitant).
   */
  dates: DateISO[];
  /**
   * Le client peut-il aussi réserver le jour de son choix, en plus des jours
   * programmés (demande de l'exploitant, 7 décembre 2026) ? Oui : tous les
   * jours des soixante prochains se réservent, sauf un jour fermé depuis le
   * tableau de bord ou pris par une autre sortie, et toujours dans le délai
   * de réservation. Non : seulement les jours programmés.
   */
  jourAuChoix: boolean;
  personnesMin: number;
  personnesMax: number;
  /** Le jour où la réservation en ligne ouvre, à minuit heure du Bénin. */
  ouverture: DateISO;
  /** Jusqu'à combien d'heures avant le départ on réserve en ligne. */
  clotureHeuresAvant: number;
}

/**
 * Padel bike avant tout réglage : le soir à 18 h 30, retour des vélos à
 * 22 h 30, ouverture en ligne le vendredi 20 novembre 2026 (décisions de
 * l'exploitant). Aucun jour programmé, mais le client choisit son jour
 * (demande du 7 décembre 2026) : tous les jours se réservent. Comme le
 * reste, cela se règle dans /admin/reglages.
 */
export const REGLAGES_PADEL_PAR_DEFAUT: ReglagesPadel = {
  prixXof: PRIX_PADEL_BIKE_XOF,
  depart: "18:30",
  retour: "22:30",
  dureePadelHeures: DUREE_PADEL_HEURES,
  jours: [],
  dates: [],
  jourAuChoix: true,
  personnesMin: 2,
  personnesMax: 12,
  ouverture: "2026-11-20",
  clotureHeuresAvant: 3,
};

const heureMinute = z.string().trim().regex(FORMAT_HEURE, "Heure attendue au format 18:30.");

export const schemaReglagesPadel = z
  .object({
    prixXof: z
      .number({ invalid_type_error: "Prix attendu en francs CFA." })
      .int("Prix en francs entiers.")
      .min(200, `200 F au moins${INSECABLE}: le Mobile Money n'encaisse pas moins.`)
      .max(1_000_000),
    depart: heureMinute,
    retour: heureMinute,
    dureePadelHeures: z
      .number({ invalid_type_error: "Durée attendue en heures." })
      .min(0.5, "Une demi-heure au moins.")
      .max(8, "Huit heures au plus.")
      .multipleOf(0.5, "Durée à la demi-heure près."),
    jours: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .transform((jours) => [...new Set(jours)].sort((a, b) => a - b)),
    dates: z
      .array(z.string().refine(estDateISOValide, "Date attendue au format AAAA-MM-JJ."))
      .max(400, "400 dates au plus.")
      .transform((dates) => [...new Set(dates)].sort()),
    // Absent d'une page d'administration ouverte avant ce réglage : sa valeur par défaut.
    jourAuChoix: z.boolean().default(true),
    personnesMin: z.number().int().min(1, "Une personne au moins.").max(12, "Douze au plus."),
    personnesMax: z.number().int().min(1, "Une personne au moins.").max(12, "Douze au plus par réservation."),
    ouverture: z.string().refine(estDateISOValide, "Date attendue au format AAAA-MM-JJ."),
    clotureHeuresAvant: z
      .number({ invalid_type_error: "Délai attendu en heures." })
      .int("Délai en heures entières.")
      .min(0)
      .max(72, "Trois jours au plus."),
  })
  .refine((r) => minutesDe(r.retour) > minutesDe(r.depart), {
    message: "Le retour doit suivre le départ.",
    path: ["retour"],
  })
  .refine((r) => minutesDe(r.retour) <= 23 * 60, {
    message: "Les vélos rentrent à 23 h au plus tard.",
    path: ["retour"],
  })
  // Le comptoir n'enregistre pas de départ à 22 h ou plus tard : un départ
  // réglé plus tard ne pourrait plus s'y vendre.
  .refine((r) => minutesDe(r.depart) < 22 * 60, {
    message: "Départ avant 22 h.",
    path: ["depart"],
  })
  .refine((r) => r.personnesMin <= r.personnesMax, {
    message: "Le minimum dépasse le maximum.",
    path: ["personnesMin"],
  });

/**
 * Les heures pleines pendant lesquelles les vélos de Padel bike sont pris :
 * de l'heure du départ, arrondie en dessous, à celle du retour, arrondie
 * au-dessus. C'est ce créneau que la base retient.
 */
export function blocPadel(reglages: Pick<ReglagesPadel, "depart" | "retour">): { heureDebut: number; heureFin: number } {
  return {
    heureDebut: Math.floor(minutesDe(reglages.depart) / 60),
    heureFin: Math.ceil(minutesDe(reglages.retour) / 60),
  };
}

/* ------------------------------------------------------- Location libre */

/** Un palier de la grille : une durée, en heures, et son prix en ligne. */
export interface PalierLocation {
  heures: number;
  prixXof: number;
}

/**
 * La location libre, telle que l'exploitant la règle (demande du
 * 29 novembre 2026) : les heures en ligne, la caution et la grille des prix.
 * Son ouverture en ligne n'est pas ici : c'est l'interrupteur du tableau de
 * bord (`CODE_LOCATION_LIBRE`), que la page Réglages des produits montre et
 * règle aussi.
 */
export interface ReglagesLocationLibre extends HorairesLocationLibre {
  /** La caution par vélo, remise en espèces au départ, rendue au retour. */
  cautionXof: number;
  /**
   * Les prix en ligne de chaque gamme, par durée, les frais du paiement en
   * ligne compris (`FRAIS_PAIEMENT_EN_LIGNE_XOF`) : au comptoir, en espèces,
   * ils s'en retirent. Une durée absente d'une gamme ne s'y propose pas ;
   * celle d'une heure est obligatoire (`MESSAGE_PRIX_UNE_HEURE`).
   */
  grille: Record<GammeVelo, PalierLocation[]>;
  /**
   * Le délai, en minutes, entre le retour d'une location libre et le départ
   * d'une sortie en groupe sur le même vélo (demande de l'exploitant,
   * 7 décembre 2026) : le temps de vérifier et de préparer le vélo rendu.
   * Une location ne peut pas rentrer moins de ce délai avant le départ d'un
   * groupe qui prend son vélo, en ligne comme au comptoir. Zéro : le vélo
   * rendu à 8 h repart à 8 h, comme avant.
   */
  delaiAvantGroupeMinutes: number;
}

/** Le délai le plus long qu'on peut régler, en minutes : une heure. */
export const DELAI_AVANT_GROUPE_MAX_MINUTES = 60;

/** Avant tout réglage : les heures, la caution et la grille d'avant le 29 novembre, 7 h le week-end, 15 minutes de délai avant un groupe. */
export const REGLAGES_LOCATION_LIBRE_PAR_DEFAUT: ReglagesLocationLibre = {
  ...HORAIRES_LOCATION_LIBRE_PAR_DEFAUT,
  cautionXof: CAUTION_LOCATION_LIBRE_XOF,
  grille: GRILLE_HORAIRE,
  delaiAvantGroupeMinutes: 15,
};

const heurePleine = z
  .number({ invalid_type_error: `Heure attendue, de 0 à ${DERNIERE_HEURE_REGLABLE}.` })
  .int("Heure pleine, par exemple 7, 8 ou 20.")
  .min(0, `De 0 à ${DERNIERE_HEURE_REGLABLE}.`)
  .max(DERNIERE_HEURE_REGLABLE, `De 0 à ${DERNIERE_HEURE_REGLABLE}.`);

/**
 * Le prix d'une heure manque dans une gamme. Il est obligatoire : c'est le
 * prix « à l'heure » que le site annonce partout (« dès 1 125 F l'heure »),
 * et que les données pour Google déclarent à l'heure. Les autres durées
 * peuvent manquer : elles ne se proposent pas dans la gamme.
 */
export const MESSAGE_PRIX_UNE_HEURE = "Le prix d'une heure est obligatoire, c'est le prix à l'heure que le site annonce.";

const paliers = z
  .array(
    z.object({
      heures: z.number().int().refine((heures) => DUREES_LOCATION_LIBRE.includes(heures), "Durée non proposée."),
      prixXof: z
        .number({ invalid_type_error: "Prix attendu en francs CFA." })
        .int("Prix en francs entiers.")
        .min(200, "200 F au moins, le Mobile Money n'encaisse pas moins.")
        .max(1_000_000, "1 000 000 F au plus."),
    }),
  )
  .min(1, "Un prix au moins par gamme.")
  .refine((liste) => new Set(liste.map((palier) => palier.heures)).size === liste.length, "Une durée en double.")
  .refine((liste) => liste.some((palier) => palier.heures === 1), MESSAGE_PRIX_UNE_HEURE)
  .transform((liste) => [...liste].sort((a, b) => a.heures - b.heures));

export const schemaReglagesLocationLibre = z
  .object({
    premierDepartSemaine: heurePleine,
    premierDepartWeekend: heurePleine,
    dernierDepart: heurePleine,
    retourAuPlusTard: heurePleine,
    cautionXof: z
      .number({ invalid_type_error: "Caution attendue en francs CFA." })
      .int("Caution en francs entiers.")
      .min(0, "Zéro au moins.")
      .max(1_000_000, "1 000 000 F au plus."),
    grille: z.object({ CLASSIQUE: paliers, PREMIUM: paliers, PRESTIGE: paliers }),
    // Absent d'une page d'administration ouverte avant ce réglage : sa valeur par défaut.
    delaiAvantGroupeMinutes: z
      .number({ invalid_type_error: `Délai attendu en minutes, de 0 à ${DELAI_AVANT_GROUPE_MAX_MINUTES}.` })
      .int("Délai en minutes entières.")
      .min(0, `De 0 à ${DELAI_AVANT_GROUPE_MAX_MINUTES} minutes.`)
      .max(DELAI_AVANT_GROUPE_MAX_MINUTES, `De 0 à ${DELAI_AVANT_GROUPE_MAX_MINUTES} minutes.`)
      .default(REGLAGES_LOCATION_LIBRE_PAR_DEFAUT.delaiAvantGroupeMinutes),
  })
  .refine((r) => r.premierDepartSemaine < r.dernierDepart, {
    message: "Le premier départ doit précéder le dernier.",
    path: ["premierDepartSemaine"],
  })
  .refine((r) => r.premierDepartWeekend < r.dernierDepart, {
    message: "Le premier départ doit précéder le dernier.",
    path: ["premierDepartWeekend"],
  })
  .refine((r) => r.dernierDepart < r.retourAuPlusTard, {
    message: "Le retour doit suivre le dernier départ.",
    path: ["retourAuPlusTard"],
  });

/* ------------------------------------------------------ Tous les produits */

export interface ReglagesProduits {
  padel: ReglagesPadel;
  locationLibre: ReglagesLocationLibre;
}

export const REGLAGES_PAR_DEFAUT: ReglagesProduits = {
  padel: REGLAGES_PADEL_PAR_DEFAUT,
  locationLibre: REGLAGES_LOCATION_LIBRE_PAR_DEFAUT,
};

/** Les clés de ParametreAdmin sous lesquelles chaque produit range ses réglages. */
export const CLES_REGLAGES = {
  padel: "reglages:padel-bike",
  locationLibre: "reglages:location-libre",
} as const satisfies Record<keyof ReglagesProduits, string>;

/**
 * Les réglages enregistrés d'un produit, sur ses valeurs par défaut : un
 * champ absent (ajouté au produit depuis) garde sa valeur par défaut. Un
 * réglage illisible retombe sur le défaut, et le dit dans le journal.
 */
function fusionner<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, defaut: T, brut: string | null, cle: string): T {
  if (!brut) return defaut;
  try {
    const analyse = schema.safeParse({ ...defaut, ...JSON.parse(brut) });
    if (analyse.success) return analyse.data;
    console.error(`[reglages] ${cle} illisible, valeurs par défaut :`, analyse.error.errors[0]?.message);
  } catch {
    console.error(`[reglages] ${cle} n'est pas du JSON, valeurs par défaut.`);
  }
  return defaut;
}

/**
 * Les réglages de tous les produits, lus par `lire` (une clé de
 * ParametreAdmin). Le serveur et la base s'en servent, chacun avec sa façon
 * de lire ; une base injoignable fait échouer la lecture plutôt que de
 * vendre au prix par défaut.
 */
export async function lireReglagesAvec(lire: (cle: string) => Promise<string | null>): Promise<ReglagesProduits> {
  const [padel, locationLibre] = await Promise.all([lire(CLES_REGLAGES.padel), lire(CLES_REGLAGES.locationLibre)]);
  return {
    padel: fusionner(schemaReglagesPadel, REGLAGES_PADEL_PAR_DEFAUT, padel, CLES_REGLAGES.padel),
    locationLibre: fusionner(
      schemaReglagesLocationLibre,
      REGLAGES_LOCATION_LIBRE_PAR_DEFAUT,
      locationLibre,
      CLES_REGLAGES.locationLibre,
    ),
  };
}
