/**
 * Calcul du devis.
 *
 * Un seul endroit calcule un prix dans tout le projet : le parcours de
 * réservation, l'API et l'espace d'exploitation appellent tous
 * `calculerDevis`. Le montant affiché au client est donc, par
 * construction, celui qui sera enregistré.
 *
 * Le prix ne dépend plus du vélo mais de l'offre choisie :
 *
 *  - **road trip** : forfait par personne, selon la gamme du vélo ;
 *  - **location libre** : grille horaire, selon la gamme du vélo ;
 *  - **Octobre rose** : un prix par personne, le même pour tous les vélos,
 *    celui de la sortie du jour choisi (src/data/octobre-rose.ts).
 *
 * La tarification journalière (majoration de haute saison, remises de
 * durée) a été retirée : elle ne correspondait plus à l'activité.
 */

import { optionsLocation } from "@/data/catalogue";
import { sortieOctobreRoseDu, texteOffertOctobreRose } from "@/data/octobre-rose";
import {
  COCOS_ROAD_TRIP,
  FRAIS_PAIEMENT_EN_LIGNE_XOF,
  creneauDuJour,
  motifRoadTripGamme,
  prixLocationLibre,
  PRIX_GBASHI_BIKE_XOF,
  prixRoadTripDu,
  type CodeOffre,
  type GammeVelo,
} from "@/data/offres";
import { formatDureeHeures, REGLAGES_PAR_DEFAUT, type ReglagesProduits } from "@/data/reglages";
import type { DateISO } from "./dates";
import { formatXof } from "./format";
import type { OptionLocation } from "./types";

export interface OptionChoisie {
  code: string;
  quantite: number;
}

export interface LigneDevis {
  libelle: string;
  detail: string;
  montantXof: number;
}

export interface ParametresDevis {
  offre: CodeOffre;
  /**
   * Gamme du velo choisi : c'est elle qui commande le prix.
   *
   * Obligatoire pour le road trip et la location libre depuis que la
   * plaquette distingue Classique, Premium et Prestige. Sans elle, il n'y
   * a pas de tarif a appliquer, et en inventer un serait pire que
   * d'echouer. Octobre rose s'en passe : son prix ne depend pas du velo.
   */
  gamme?: GammeVelo;
  /** Road trip et Octobre rose : nombre de participants. Un par défaut. */
  nombrePersonnes?: number;
  /**
   * Octobre rose : le jour de la sortie choisie, AAAA-MM-JJ. C'est lui qui
   * désigne la sortie, donc son prix ; un jour sans sortie n'a pas de tarif.
   * Ignoré par les autres formules.
   */
  date?: DateISO;
  /** Location libre : durée en heures, telle que publiée dans la grille. */
  dureeHeures?: number;
  options?: OptionChoisie[];
  /**
   * Code de parrainage déjà vérifié par l'appelant.
   *
   * Le devis ne le valide pas : il ne sait rien des dates de validité ni
   * des quotas, et un module de tarification qui interrogerait la base ne
   * serait plus une fonction pure. C'est le dépôt qui vérifie, dans la
   * transaction qui crée la réservation, puis passe ici le montant retenu.
   */
  remise?: { code: string; montantXof: number };
  /**
   * Vente réglée en espèces au comptoir : au prix de la plaquette, sans les
   * frais du paiement en ligne que portent les tarifs du site (cf.
   * `FRAIS_PAIEMENT_EN_LIGNE_XOF`), Padel bike compris. Octobre rose fait exception : son prix
   * au comptoir est celui de la sortie (`prixComptoirXof`). Gbashi bike
   * aussi, vendu sur commande : son prix n'a pas de frais à retirer. Le serveur ne
   * l'accorde qu'à une vente saisie dans l'administration, jamais à une
   * réservation en ligne.
   */
  especes?: boolean;
}

export interface Devis {
  offre: CodeOffre;
  /** `null` pour Octobre rose, dont le prix ne dépend pas du vélo. */
  gamme: GammeVelo | null;
  nombrePersonnes: number;
  dureeHeures: number | null;
  sousTotalXof: number;
  optionsXof: number;
  /** Réduction accordée par un code de parrainage, zéro sans code. */
  remiseXof: number;
  /**
   * Caution demandée. Elle n'est PAS encaissée en ligne : elle est
   * remise en espèces au départ, en même temps que la pièce d'identité,
   * et rendue à la restitution du vélo.
   */
  cautionXof: number;
  totalXof: number;
  /** Montant réellement débité en ligne : le total, hors caution. */
  aPayerXof: number;
  lignes: LigneDevis[];
  optionsDetaillees: { option: OptionLocation; quantite: number; montantXof: number }[];
}

/** Erreur métier : durée hors de la grille publiée. */
export class DureeNonTarifeeError extends Error {
  constructor(heures: number) {
    super(`Aucun tarif publié pour ${heures} heures de location libre.`);
    this.name = "DureeNonTarifeeError";
  }
}

/** Erreur métier : rien ne fixe le prix demandé (gamme absente, jour sans sortie Octobre rose). */
export class TarifIntrouvableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TarifIntrouvableError";
  }
}

/**
 * Le devis d'une demande. `reglages` porte ce que l'exploitant règle dans
 * l'administration (le prix de Padel bike, la grille et la caution de la
 * location libre) : le serveur passe ceux qu'il a lus en base, les
 * formulaires ceux que la page a reçus du serveur. Sans eux, les valeurs
 * par défaut.
 */
export function calculerDevis(parametres: ParametresDevis, reglages: ReglagesProduits = REGLAGES_PAR_DEFAUT): Devis {
  const { offre } = parametres;
  const gamme = parametres.gamme ?? null;
  const nombrePersonnes = Math.max(1, Math.min(parametres.nombrePersonnes ?? 1, 12));

  const lignes: LigneDevis[] = [];
  let sousTotalXof: number;
  let cautionXof: number;
  let dureeHeures: number | null = null;
  // En espèces au comptoir : le prix de la plaquette, sans les frais du
  // paiement en ligne que portent les tarifs du site.
  const fraisRetires = parametres.especes ? FRAIS_PAIEMENT_EN_LIGNE_XOF : 0;

  if (offre === "padel-bike") {
    // Padel bike : le prix par personne réglé dans l'administration, quel que
    // soit le vélo. C'est le prix en ligne : en espèces au comptoir, les frais
    // du paiement en ligne s'en retirent (3 625 F en ligne, 3 500 F au
    // comptoir, demande du responsable du 19 novembre 2026).
    const { prixXof, dureePadelHeures } = reglages.padel;
    const prixUnitaire = prixXof - fraisRetires;
    sousTotalXof = prixUnitaire * nombrePersonnes;
    cautionXof = 0;
    lignes.push({
      libelle: nombrePersonnes > 1 ? `Padel bike, ${nombrePersonnes} personnes` : "Padel bike, 1 personne",
      detail: `${formatXof(prixUnitaire)} par personne, le vélo et ${formatDureeHeures(dureePadelHeures)} de padel`,
      montantXof: sousTotalXof,
    });
  } else if (offre === "octobre-rose") {
    const sortie = parametres.date ? sortieOctobreRoseDu(parametres.date) : null;
    if (!sortie) throw new TarifIntrouvableError("Aucune sortie Octobre rose ce jour-là.");
    // Un prix par personne, quel que soit le vélo attribué. Au comptoir, le
    // prix est celui que Bike Land a fixé pour la sortie, et non le prix en
    // ligne moins les frais : les 125 F ne s'en retirent pas.
    const prixUnitaire = parametres.especes ? sortie.prixComptoirXof : sortie.prixXof;
    sousTotalXof = prixUnitaire * nombrePersonnes;
    cautionXof = 0;
    lignes.push({
      libelle:
        nombrePersonnes > 1 ? `Octobre rose, ${nombrePersonnes} personnes` : "Octobre rose, 1 personne",
      detail: `${formatXof(prixUnitaire)} par personne, vélo et casque compris, ${texteOffertOctobreRose()} offerts`,
      montantXof: sousTotalXof,
    });
  } else if (!gamme) {
    throw new TarifIntrouvableError("La gamme du vélo est nécessaire pour fixer ce prix.");
  } else if (offre === "gbashi-bike") {
    // Gbashi bike, sur commande : le prix de la gamme, par personne, le même
    // au comptoir (il ne se paie jamais en ligne). Eau et cocos compris.
    const prixUnitaire = PRIX_GBASHI_BIKE_XOF[gamme];
    sousTotalXof = prixUnitaire * nombrePersonnes;
    cautionXof = 0;
    lignes.push({
      libelle: nombrePersonnes > 1 ? `Gbashi bike, ${nombrePersonnes} personnes` : "Gbashi bike, 1 personne",
      detail: `${formatXof(prixUnitaire)} par personne, séance de sport, eau et ${COCOS_ROAD_TRIP} cocos compris`,
      montantXof: sousTotalXof,
    });
  } else if (offre === "road-trip") {
    // Le prix du jour du départ : Gbashi bike, le dimanche, a le sien. Sans
    // jour, celui du road trip du samedi. Une gamme qui ne roule pas ce
    // départ n'a pas de prix (le Classique, le samedi) : refusé, pas deviné.
    const prixDuJour = prixRoadTripDu(gamme, parametres.date);
    if (prixDuJour === null) {
      throw new TarifIntrouvableError(
        motifRoadTripGamme(gamme, parametres.date) ?? "Cette gamme ne roule pas ce road trip.",
      );
    }
    const creneau = parametres.date ? creneauDuJour(parametres.date) : undefined;
    // Un départ sur commande (Gbashi bike) ne se paie jamais en ligne : son
    // prix ne porte pas les frais du paiement en ligne, le comptoir n'a
    // rien à en retirer.
    const prixUnitaire = prixDuJour - (creneau && !creneau.enLigne ? 0 : fraisRetires);
    const cocos = COCOS_ROAD_TRIP;
    const nom = creneau?.produit ?? "Road trip";
    sousTotalXof = prixUnitaire * nombrePersonnes;
    cautionXof = 0;
    lignes.push({
      libelle: nombrePersonnes > 1 ? `${nom}, ${nombrePersonnes} personnes` : `${nom}, 1 personne`,
      detail:
        `${prixUnitaire.toLocaleString("fr-FR")} FCFA par personne, eau et ` +
        `${cocos > 1 ? `${cocos} cocos` : "1 coco"} compris`,
      montantXof: sousTotalXof,
    });
  } else {
    dureeHeures = parametres.dureeHeures ?? 1;
    // La grille et la caution réglées dans l'administration : les prix en
    // ligne, frais du paiement en ligne compris ; au comptoir, ces frais
    // s'en retirent.
    const prix = prixLocationLibre(gamme, dureeHeures, reglages.locationLibre.grille);
    // Une durée hors grille n'est pas arrondie en silence : elle est
    // refusée. Inventer un prix serait pire que de renvoyer une erreur.
    if (prix === null) throw new DureeNonTarifeeError(dureeHeures);

    // Un vélo par personne : le prix et la caution se comptent par vélo.
    sousTotalXof = (prix - fraisRetires) * nombrePersonnes;
    cautionXof = reglages.locationLibre.cautionXof * nombrePersonnes;
    lignes.push({
      libelle:
        nombrePersonnes > 1
          ? `Location libre, ${dureeHeures} h, ${nombrePersonnes} vélos`
          : `Location libre, ${dureeHeures} h`,
      detail:
        nombrePersonnes > 1
          ? `${(prix - fraisRetires).toLocaleString("fr-FR")} FCFA par vélo, casque et antivol compris`
          : "Vélo, casque et antivol compris",
      montantXof: sousTotalXof,
    });
  }

  const optionsDetaillees = (parametres.options ?? [])
    .map((choix) => {
      const option = optionsLocation.find((o) => o.code === choix.code);
      if (!option || choix.quantite < 1) return null;
      const quantite = option.quantifiable ? Math.min(choix.quantite, 6) : 1;
      return { option, quantite, montantXof: option.prixXof * quantite };
    })
    .filter((ligne): ligne is NonNullable<typeof ligne> => ligne !== null);

  const optionsXof = optionsDetaillees.reduce((total, ligne) => total + ligne.montantXof, 0);

  for (const ligne of optionsDetaillees) {
    lignes.push({
      libelle: ligne.option.libelle + (ligne.quantite > 1 ? ` × ${ligne.quantite}` : ""),
      detail: ligne.option.description,
      montantXof: ligne.montantXof,
    });
  }

  // La réduction s'applique après les options, sur le total : c'est ce que
  // le client comprend d'un « −1 % », et elle est plafonnée par
  // `reductionPour`, donc jamais de total négatif ni de montant trop bas
  // pour être encaissé.
  const avantRemise = sousTotalXof + optionsXof;
  const remiseXof = Math.min(Math.max(parametres.remise?.montantXof ?? 0, 0), avantRemise);

  if (remiseXof > 0 && parametres.remise) {
    lignes.push({
      libelle: `Code ${parametres.remise.code}`,
      detail: "Parrainage partenaire",
      // Négatif : le récapitulatif l'affiche avec un signe moins, sans
      // avoir à connaître la nature de la ligne.
      montantXof: -remiseXof,
    });
  }

  const totalXof = avantRemise - remiseXof;

  return {
    offre,
    gamme,
    nombrePersonnes,
    dureeHeures,
    sousTotalXof,
    optionsXof,
    remiseXof,
    cautionXof,
    totalXof,
    aPayerXof: totalXof,
    lignes,
    optionsDetaillees,
  };
}
