import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { creneauOctobreRose, OCTOBRE_ROSE, sortieOctobreRoseDu } from "@/data/octobre-rose";
import {
  DUREE_ROAD_TRIP_HEURES,
  estSurCommande,
  EXPIRATION_PANIER_MINUTES,
  FERMETURE_RESERVATIONS_HEURE,
  heureAuBenin,
  locationLibreEnLigne,
  MESSAGE_LOCATION_LIBRE_FERMEE,
  motifBornesLocation,
  motifGroupeRoadTrip,
  motifRoadTripGamme,
  OUVERTURE_RESERVATIONS_HEURE,
  personnesMinRoadTrip,
  reouvertureReservations,
  reservationsOuvertes,
  SORTIES_SUR_COMMANDE,
} from "@/data/offres";
import { JOURS_RESERVABLES_PADEL, motifRefusPadel } from "@/data/padel-bike";
import { blocPadel, REGLAGES_PADEL_PAR_DEFAUT, REGLAGES_PAR_DEFAUT } from "@/data/reglages";
import { ajouterJours } from "@/lib/dates";
import { lireReglages } from "@/lib/reglages";
import { identifiantAppelant } from "@/lib/anti-force-brute";
import { ConflitDisponibiliteError, depot, HoraireIndisponibleError } from "@/lib/db";
import { messagePlacesManquantes, messageVelosManquants, type DemandeReservation } from "@/lib/db/contrat";
import { envoyerConfirmation, envoyerFacture, envoyerNotificationAdmin } from "@/lib/email";
import { numeroDeFacture } from "@/lib/facture";
import { formatDateAvecJour, formatXof } from "@/lib/format";
import { insecables } from "@/lib/offres-groupe/textes-chat";
import { encaisser, fournisseurActif } from "@/lib/paiement";
import { journaliserRefus } from "@/lib/refus";
import { estEnAttente } from "@/lib/reservations";
import { site, urlDuSite } from "@/lib/site";
import { calculerDevis, DureeNonTarifeeError, TarifIntrouvableError } from "@/lib/tarification";
import { genererToken } from "@/lib/tokens";
import type { Reservation } from "@/lib/types";
import {
  erreursParChamp,
  schemaInscriptionOctobreRose,
  schemaReservation,
  schemaReservationPadel,
} from "@/lib/validation";
import {
  contexteLocationLibre,
  lireOuverture,
  motifDeRefus,
  padelBikeOuvertEnLigne,
  refusInscriptionOctobreRose,
} from "@/lib/ouverture";

/**
 * Création d'une réservation.
 *
 * Enchaînement : validation → encaissement → écriture (qui refait la
 * vérification de disponibilité dans sa transaction) → emails.
 *
 * L'écriture est la dernière autorité sur la disponibilité : si deux
 * clients paient à la même seconde pour le même vélo, le second reçoit un
 * 409 et son paiement est à rembourser, cas signalé explicitement plutôt
 * que masqué.
 *
 * Trois portes d'entrée, une seule suite : le tunnel, pour une gamme
 * (road trip ou location libre), l'inscription à Octobre rose et la
 * réservation de Padel bike, sans vélo, que le dépôt attribue lui-même.
 * Une fois la demande vérifiée, l'écriture, l'encaissement et les emails
 * sont les mêmes.
 */
export async function POST(requete: Request) {
  const corps: unknown = await requete.json().catch(() => null);
  const offre = corps && typeof corps === "object" ? (corps as { offre?: unknown }).offre : undefined;
  const preparation =
    offre === "octobre-rose"
      ? await preparerOctobreRose(corps, requete)
      : offre === "padel-bike"
        ? await preparerPadelBike(corps, requete)
        : await preparerReservation(corps);
  if ("refus" in preparation) return preparation.refus;
  return creerEtEncaisser(preparation.demande);
}

type Preparation = { refus: NextResponse } | { demande: DemandeReservation };

/**
 * Contrôle avant toute écriture : sans moyen d'encaisser, on ne crée pas
 * de réservation qui resterait éternellement en attente de paiement.
 */
function paiementIndisponible(): NextResponse | null {
  if (fournisseurActif() !== "indisponible") return null;
  console.error("[reservations] aucune clé SasPay configurée : réservation refusée.");
  return NextResponse.json(
    {
      erreur:
        "Le paiement en ligne est momentanément indisponible. " +
        `Appelez-nous au ${site.telephone}, nous prenons votre réservation par téléphone.`,
    },
    { status: 503 },
  );
}

/* ------------------------------------------------------- Le tunnel */

/** Une durée que la grille réglée ne propose plus dans la gamme demandée. */
const MESSAGE_DUREE_RETIREE =
  "Cette durée n'est plus proposée pour cette gamme. Choisissez une autre durée. Aucun montant n'a été prélevé.";

/**
 * Ce qui a changé depuis que la page a montré le prix d'une location libre,
 * dit au client, ou `null` sans changement. Le total se compare avant
 * remise, la caution pour tous les vélos.
 */
function messagePrixChange(
  attendu: { totalXof: number; cautionXof: number },
  devis: { totalXof: number; cautionXof: number },
): string | null {
  if (attendu.totalXof !== devis.totalXof) {
    return insecables(
      `Le prix vient de changer : ${formatXof(devis.totalXof)} au lieu de ${formatXof(attendu.totalXof)}. ` +
        "Vérifiez le nouveau montant, puis validez de nouveau. Aucun montant n'a été prélevé.",
    );
  }
  if (attendu.cautionXof !== devis.cautionXof) {
    return insecables(
      devis.cautionXof > 0
        ? `La caution vient de changer : ${formatXof(devis.cautionXof)} au lieu de ${formatXof(attendu.cautionXof)}, ` +
            "remise en espèces au départ. Vérifiez-la, puis validez de nouveau. Aucun montant n'a été prélevé."
        : "Il n'y a plus de caution à laisser au départ : vérifiez votre réservation, puis validez de nouveau. " +
            "Aucun montant n'a été prélevé.",
    );
  }
  return null;
}

/**
 * L'heure de fin découle de la formule : le road trip dure le temps de son
 * créneau encadré, la location libre le nombre d'heures acheté.
 */
function heureFinDemandee(donnees: { offre: string; heureDebut: number; dureeHeures?: number }): number {
  return donnees.offre === "road-trip"
    ? donnees.heureDebut + DUREE_ROAD_TRIP_HEURES
    : donnees.heureDebut + (donnees.dureeHeures ?? 1);
}

async function preparerReservation(corps: unknown): Promise<Preparation> {
  const analyse = schemaReservation.safeParse(corps);

  if (!analyse.success) {
    return {
      refus: NextResponse.json(
        { erreur: "Formulaire incomplet.", champs: erreursParChamp(analyse.error) },
        { status: 422 },
      ),
    };
  }

  const donnees = analyse.data;

  // La location libre en ligne fermée depuis le tableau de bord (ou la page
  // Réglages des produits) : refusée ici, pour une page restée ouverte comme
  // pour un appel direct. Le comptoir, lui, la vend toujours.
  const ouverture = await lireOuverture();
  const locationLibre = locationLibreEnLigne(ouverture);

  // La nuit, aucun road trip n'est créé. Le site prévient déjà, mais
  // c'est ici que la règle tient, pour une page restée ouverte depuis
  // l'après-midi comme pour un appel direct. La location libre, elle, se
  // réserve à toute heure, quand elle est ouverte en ligne.
  if (donnees.offre === "road-trip" && !reservationsOuvertes()) {
    return {
      refus: NextResponse.json(
        {
          erreur: insecables(
            `Le road trip se réserve en ligne de ${OUVERTURE_RESERVATIONS_HEURE} h à ` +
              `${FERMETURE_RESERVATIONS_HEURE} h. La réservation rouvre ${reouvertureReservations()}` +
              `${locationLibre ? " ; la location libre, elle, reste ouverte" : ""}. Aucun montant n'a été prélevé.`,
          ),
          code: "FERME",
        },
        { status: 403 },
      ),
    };
  }

  if (donnees.offre === "location-libre" && !locationLibre) {
    return {
      refus: NextResponse.json(
        { erreur: `${MESSAGE_LOCATION_LIBRE_FERMEE} Aucun montant n'a été prélevé.`, code: "FERME" },
        { status: 403 },
      ),
    };
  }

  // Les heures de la location libre ce jour-là, réglées dans
  // l'administration (le premier départ, plus tôt le week-end, le dernier,
  // le retour), et les sorties en groupe déjà réservées, qui prennent leurs
  // heures. La transaction qui écrit relit ces sorties.
  const contexte = donnees.offre === "location-libre" ? await contexteLocationLibre(donnees.dateDebut) : null;
  if (contexte && donnees.dureeHeures !== undefined) {
    // La durée doit avoir un prix dans la grille réglée pour la gamme : une
    // page ouverte avant un changement de grille peut encore la proposer.
    // La réponse porte la grille du moment : le tunnel la reprend.
    const gammeDemandee = donnees.veloId ? (await depot.trouverVeloParId(donnees.veloId))?.gamme : donnees.gamme;
    if (gammeDemandee && !contexte.reglages.grille[gammeDemandee].some((palier) => palier.heures === donnees.dureeHeures)) {
      return {
        refus: NextResponse.json(
          { erreur: MESSAGE_DUREE_RETIREE, champs: { dureeHeures: MESSAGE_DUREE_RETIREE }, locationLibre: contexte.reglages },
          { status: 422 },
        ),
      };
    }
    const horsHeures = motifBornesLocation(donnees.dateDebut, donnees.heureDebut, donnees.dureeHeures, contexte.horaires);
    if (horsHeures) {
      const message = `${horsHeures} Aucun montant n'a été prélevé.`;
      return {
        refus: NextResponse.json({ erreur: message, champs: { heureDebut: message } }, { status: 422 }),
      };
    }
    // Le prix ou la caution a changé dans l'administration depuis que la page
    // les a montrés : on ne fait pas payer un autre montant que celui vu. La
    // réponse porte la grille et la caution du moment, que le tunnel affiche
    // avant un nouvel essai.
    if (donnees.attendu && gammeDemandee) {
      const devis = calculerDevis(
        {
          offre: "location-libre",
          gamme: gammeDemandee,
          nombrePersonnes: donnees.nombrePersonnes,
          dureeHeures: donnees.dureeHeures,
          options: donnees.options,
        },
        { ...REGLAGES_PAR_DEFAUT, locationLibre: contexte.reglages },
      );
      const changement = messagePrixChange(donnees.attendu, devis);
      if (changement) {
        return {
          refus: NextResponse.json({ erreur: changement, code: "PRIX", locationLibre: contexte.reglages }, { status: 409 }),
        };
      }
    }
  }

  const indisponible = paiementIndisponible();
  if (indisponible) return { refus: indisponible };

  // Créneau ou jour fermé depuis le tableau de bord : complet, ou
  // volontairement retiré. Vérifié ici et non seulement à l'affichage,
  // une page restée ouverte pouvant encore le proposer. Gbashi bike, le
  // dimanche, est refusé ici aussi : il se commande sur WhatsApp, et le
  // motif donne le numéro. Une location libre sur les heures d'une sortie
  // réservée ce jour-là aussi.
  const refus = motifDeRefus(ouverture, donnees, contexte?.sorties);
  if (refus) {
    await journaliserRefus({
      code: "COMPLET",
      offre: donnees.offre,
      gamme: donnees.gamme,
      date: donnees.dateDebut,
      heureDebut: donnees.heureDebut,
      heureFin: heureFinDemandee(donnees),
      personnes: donnees.nombrePersonnes,
    });
    return { refus: NextResponse.json({ erreur: refus, code: "COMPLET" }, { status: 409 }) };
  }

  // Un vélo précis : seulement depuis un tunnel ouvert avant que le site ne
  // fasse choisir une gamme. Sinon, la gamme choisie, dont les vélos sont
  // attribués à l'écriture.
  const velo = donnees.veloId ? await depot.trouverVeloParId(donnees.veloId) : null;
  if (donnees.veloId && !velo) {
    return { refus: NextResponse.json({ erreur: "Ce vélo n'existe pas." }, { status: 404 }) };
  }
  const gamme = velo ? velo.gamme : donnees.gamme!;

  // Le road trip du samedi se roule en Premium ou Prestige : une page
  // restée ouverte, un ancien lien ou un appel direct ne réservent pas un
  // Classique sur ce départ.
  // La location libre fermée en ligne : le motif ne renvoie pas vers elle.
  const horsGamme = donnees.offre === "road-trip" ? motifRoadTripGamme(gamme, donnees.dateDebut, locationLibre) : null;
  if (horsGamme) {
    return { refus: NextResponse.json({ erreur: horsGamme, code: "GAMME" }, { status: 409 }) };
  }

  // Le road trip du samedi se fait en groupe de dix au moins : une page
  // restée ouverte ou un appel direct ne réservent pas pour moins.
  const groupeTropPetit =
    donnees.offre === "road-trip" ? motifGroupeRoadTrip(donnees.dateDebut, donnees.nombrePersonnes, locationLibre) : null;
  if (groupeTropPetit) {
    return {
      refus: NextResponse.json(
        {
          erreur: groupeTropPetit,
          code: "GROUPE",
          champs: { nombrePersonnes: `${personnesMinRoadTrip(donnees.dateDebut)} personnes au moins.` },
        },
        { status: 422 },
      ),
    };
  }

  // La même personne a déjà une réservation qui attend son paiement pour ce
  // jour : une réponse perdue, un double clic, une page rechargée pendant
  // qu'elle valide sur son téléphone. Sans vélo précis, un second envoi
  // trouverait d'autres vélos libres de la gamme et pousserait une seconde
  // demande Mobile Money : on la renvoie vers la première. Payée, ou libérée
  // au bout du délai du panier, elle laisse réserver de nouveau.
  const email = donnees.client.email.trim().toLowerCase();
  const numero = finDeNumero(donnees.client.telephone);
  const enAttente = (
    // Une demande pas encore payée, invisible dans l'administration
    // (décision 27) : seuls ces contrôles du site la demandent au dépôt.
    await depot.listerReservations({
      statut: "EN_ATTENTE_PAIEMENT",
      depuis: donnees.dateDebut,
      jusqua: donnees.dateDebut,
      inclureNonPayees: true,
    })
  ).find(
    (r) =>
      // Octobre rose et Padel bike ont leur propre contrôle, plus bas.
      r.offre !== "octobre-rose" &&
      r.offre !== "padel-bike" &&
      r.dateDebut === donnees.dateDebut &&
      estEnAttente(r) &&
      (r.client.email.toLowerCase() === email || (numero.length === 8 && finDeNumero(r.client.telephone) === numero)),
  );
  if (enAttente) {
    return {
      refus: refusEnAttente(
        enAttente,
        `Une réservation à votre nom attend déjà son paiement pour ce jour (${enAttente.reference}).`,
        { email, numero },
      ),
    };
  }

  const heureFin = heureFinDemandee(donnees);

  // Un vélo par personne, de la gamme choisie : pas plus de vélos qu'il
  // n'en reste de cette gamme, libres à cette heure, et au moins un. Vérifié
  // ici, le compteur du site pouvant être contourné ; l'écriture revérifie,
  // en transaction, au moment d'attribuer les vélos.
  if (!velo || donnees.nombrePersonnes > 1) {
    const libresGamme = (await depot.velosLibres(donnees.dateDebut, donnees.heureDebut, heureFin, donnees.offre)).filter(
      (autre) => autre.gamme === gamme,
    ).length;
    if (donnees.nombrePersonnes > libresGamme) {
      await journaliserRefus({
        code: libresGamme === 0 ? "INDISPONIBLE" : "PLACES",
        offre: donnees.offre,
        gamme,
        date: donnees.dateDebut,
        heureDebut: donnees.heureDebut,
        heureFin,
        personnes: donnees.nombrePersonnes,
        places: libresGamme,
      });
      return {
        refus: NextResponse.json(
          {
            erreur: messageVelosManquants(gamme, libresGamme),
            code: libresGamme === 0 ? "INDISPONIBLE" : "PLACES",
            places: libresGamme,
          },
          { status: 409 },
        ),
      };
    }
  }

  // Contrôle en amont du vélo précis : évite d'encaisser pour un créneau
  // déjà pris. La garantie réelle reste l'écriture, en transaction
  // sérialisable.
  if (velo) {
    const libre = await depot.estDisponible(
      velo.id,
      donnees.dateDebut,
      donnees.dateFin,
      donnees.heureDebut,
      heureFin,
      donnees.offre,
    );
    if (!libre) {
      await journaliserRefus({
        code: "INDISPONIBLE",
        offre: donnees.offre,
        gamme,
        date: donnees.dateDebut,
        heureDebut: donnees.heureDebut,
        heureFin,
        personnes: donnees.nombrePersonnes,
      });
      return {
        refus: NextResponse.json(
          { erreur: "Ce vélo n'est plus libre sur ce créneau.", code: "INDISPONIBLE" },
          { status: 409 },
        ),
      };
    }
  }

  return {
    demande: {
      ...(velo ? { veloId: velo.id } : { gamme }),
      offre: donnees.offre,
      nombrePersonnes: donnees.nombrePersonnes,
      dureeHeures: donnees.dureeHeures,
      dateDebut: donnees.dateDebut,
      dateFin: donnees.dateFin,
      heureDebut: donnees.heureDebut,
      options: donnees.options,
      codeParrainage: donnees.codeParrainage || undefined,
      client: {
        prenom: donnees.client.prenom,
        nom: donnees.client.nom,
        email: donnees.client.email,
        telephone: donnees.client.telephone || undefined,
      },
      moyenPaiement: donnees.moyenPaiement,
      message: donnees.message,
      cgvAcceptees: donnees.cgvAcceptees,
    },
  };
}

/* ------------------------------------------------------- Octobre rose */

/**
 * Inscriptions à Octobre rose acceptées par heure depuis une même
 * adresse. Large : derrière un opérateur mobile, beaucoup de clients
 * partagent la même adresse. Il borne seulement l'automate qui
 * retiendrait toute la sortie, sans payer, à répétition.
 */
const INSCRIPTIONS_PAR_HEURE = 12;

/** Les huit derniers chiffres d'un numéro : « +229 01 97… » et « 0197… » se reconnaissent. */
const finDeNumero = (telephone?: string) => (telephone ?? "").replace(/[^0-9]/g, "").slice(-8);

/**
 * Le refus d'une seconde demande pendant qu'une première attend son paiement
 * (409 EN_ATTENTE), et la façon de la reprendre.
 *
 * Depuis la décision 27, le lien de suivi n'arrive plus par email avant le
 * paiement. Le client dont l'onglet s'est fermé pendant qu'il validait dans
 * son application Mobile Money ne pouvait plus que patienter 30 minutes.
 * Quand la nouvelle demande porte le même email ET le même numéro que la
 * première, la réponse rend donc le lien de suivi de celle-ci : la page de
 * suivi relance le paiement sur cette même demande. Ni seconde demande, ni
 * seconde retenue de vélos ; un second paiement réussi pour elle serait
 * listé à rembourser (`confirmerParSasPay`). Les deux coordonnées sont
 * exigées : le lien n'est rendu qu'à qui connaît celles de la demande, et
 * seulement pendant son délai de paiement.
 */
function refusEnAttente(
  enAttente: Reservation,
  constat: string,
  qui: { email: string; numero: string },
): NextResponse {
  const memeEmail = enAttente.client.email.trim().toLowerCase() === qui.email;
  const memeNumero = qui.numero.length === 8 && finDeNumero(enAttente.client.telephone) === qui.numero;
  const reprise =
    memeEmail && memeNumero
      ? {
          reference: enAttente.reference,
          token: genererToken(enAttente.reference),
          expireLe: new Date(enAttente.creeLe).getTime() + EXPIRATION_PANIER_MINUTES * 60_000,
        }
      : null;
  return NextResponse.json(
    {
      erreur:
        `${constat} ` +
        (reprise
          ? "Reprenez-la pour relancer la demande de paiement. "
          : "Validez la demande sur votre téléphone. ") +
        `Sans paiement, elle se libère d'elle-même au bout de ${EXPIRATION_PANIER_MINUTES} minutes.`,
      code: "EN_ATTENTE",
      ...(reprise ? { reprise } : {}),
    },
    { status: 409 },
  );
}

/**
 * L'inscription à Octobre rose : ni vélo ni heure à vérifier, ce sont ceux
 * de la sortie du jour choisi. Restent, pour ce jour-là seulement,
 * l'ouverture des inscriptions (heure limite du jour, et « Sold out »
 * depuis le tableau de bord) et les places : autant que de vélos libres sur
 * le créneau de cette sortie.
 *
 * Une inscription retient ses vélos le temps du paiement, jusqu'à cinq à
 * la fois. Deux garde-fous empêchent qu'on retienne les sorties sans payer :
 * une seule inscription en attente par email et par numéro, tous jours
 * confondus (une demande qui n'est pas arrivée se relance depuis la page de
 * suivi, montrée pendant l'attente, sans se réinscrire), et un plafond par
 * adresse.
 */
async function preparerOctobreRose(corps: unknown, requete: Request): Promise<Preparation> {
  const analyse = schemaInscriptionOctobreRose.safeParse(corps);
  if (!analyse.success) {
    return {
      refus: NextResponse.json(
        { erreur: "Formulaire incomplet.", champs: erreursParChamp(analyse.error) },
        { status: 422 },
      ),
    };
  }
  const donnees = analyse.data;

  // Le schéma n'accepte que les jours des sorties : la sortie existe.
  const sortie = sortieOctobreRoseDu(donnees.date);
  if (!sortie) {
    return {
      refus: NextResponse.json(
        { erreur: "Aucune sortie Octobre rose ce jour-là.", champs: { date: "Jour non proposé." } },
        { status: 422 },
      ),
    };
  }
  const creneau = creneauOctobreRose(sortie);

  const indisponible = paiementIndisponible();
  if (indisponible) return { refus: indisponible };

  // L'heure limite de ce jour-là, et son réglage au tableau de bord. Une
  // inscription close ou fermée pour un jour ne dit rien de l'autre.
  const refus = refusInscriptionOctobreRose(await lireOuverture(), sortie);
  if (refus) {
    // « Sold out » depuis le tableau de bord : un refus faute de place. Une
    // inscription close par l'heure (FERME) n'en est pas un.
    if (refus.code !== "FERME") {
      await journaliserRefus({
        code: "COMPLET",
        offre: "octobre-rose",
        date: creneau.date,
        heureDebut: creneau.heureDebut,
        heureFin: creneau.heureFin,
        personnes: donnees.nombrePersonnes,
      });
    }
    return {
      refus: NextResponse.json(
        { erreur: refus.erreur, code: refus.code },
        { status: refus.code === "FERME" ? 403 : 409 },
      ),
    };
  }

  let essais = 0;
  try {
    essais = await depot.compterEssai(`octobre-rose:${identifiantAppelant(requete)}`, 60 * 60);
  } catch (erreur) {
    // Compteur injoignable : on n'empêche pas une inscription pour autant.
    console.error("[reservations] compteur Octobre rose injoignable", erreur);
  }
  if (essais > INSCRIPTIONS_PAR_HEURE) {
    return {
      refus: NextResponse.json(
        {
          erreur:
            "Trop d'inscriptions depuis cette connexion en une heure. Réessayez plus tard, " +
            "ou écrivez-nous sur WhatsApp : nous vous inscrivons.",
          code: "TROP",
        },
        { status: 429 },
      ),
    };
  }

  // La même personne a déjà une inscription qui attend son paiement, quel
  // qu'en soit le jour : elle retient déjà des vélos. On la renvoie vers
  // elle au lieu d'en ouvrir une seconde, qui en retiendrait autant. Payée,
  // elle laisse s'inscrire pour un autre jour.
  const email = donnees.client.email.trim().toLowerCase();
  const numero = finDeNumero(donnees.client.telephone);
  const jours = OCTOBRE_ROSE.sorties.map((s) => s.date).sort();
  const enAttente = (
    await depot.listerReservations({
      statut: "EN_ATTENTE_PAIEMENT",
      depuis: jours[0],
      jusqua: jours[jours.length - 1],
      inclureNonPayees: true,
    })
  ).find(
    (r) =>
      r.offre === "octobre-rose" &&
      estEnAttente(r) &&
      (r.client.email.toLowerCase() === email || (numero.length === 8 && finDeNumero(r.client.telephone) === numero)),
  );
  if (enAttente) {
    const autreJour =
      enAttente.dateDebut !== sortie.date ? `, pour le ${formatDateAvecJour(enAttente.dateDebut)},` : "";
    return {
      refus: refusEnAttente(
        enAttente,
        `Une inscription à votre nom${autreJour} attend déjà son paiement (${enAttente.reference}).`,
        { email, numero },
      ),
    };
  }

  // Contrôle en amont, comme pour un vélo choisi : la transaction qui écrit
  // attribue les vélos et refait le compte. Les places sont celles de ce
  // jour-là : chaque sortie a ses vélos.
  const libres = await depot.velosLibres(creneau.date, creneau.heureDebut, creneau.heureFin, "octobre-rose");
  if (libres.length < donnees.nombrePersonnes) {
    await journaliserRefus({
      code: libres.length === 0 ? "COMPLET" : "PLACES",
      offre: "octobre-rose",
      date: creneau.date,
      heureDebut: creneau.heureDebut,
      heureFin: creneau.heureFin,
      personnes: donnees.nombrePersonnes,
      places: libres.length,
    });
    return {
      refus: NextResponse.json(
        {
          erreur: messagePlacesManquantes(libres.length),
          code: libres.length === 0 ? "COMPLET" : "PLACES",
          places: libres.length,
        },
        { status: 409 },
      ),
    };
  }

  return {
    demande: {
      offre: "octobre-rose",
      nombrePersonnes: donnees.nombrePersonnes,
      dateDebut: creneau.date,
      dateFin: creneau.date,
      heureDebut: creneau.heureDebut,
      options: [],
      client: {
        prenom: donnees.client.prenom,
        nom: donnees.client.nom,
        email: donnees.client.email,
        telephone: donnees.client.telephone,
      },
      moyenPaiement: donnees.moyenPaiement,
      message: donnees.message,
      cgvAcceptees: donnees.cgvAcceptees,
    },
  };
}

/* ------------------------------------------------------- Padel bike */

/**
 * La réservation en ligne de Padel bike : le client choisit son jour et le
 * nombre de personnes ; la sortie part à l'heure réglée dans
 * l'administration, et le dépôt attribue un vélo libre à chacun, toutes
 * gammes confondues, de l'heure pleine du départ à celle qui suit le retour.
 *
 * Tout se vérifie sur les réglages du moment (src/data/reglages.ts) :
 * refusée avant l'ouverture, un jour sans départ, passé le délai de
 * réservation, hors du nombre de personnes réglé (src/data/padel-bike.ts).
 * Fermée aussi depuis le tableau de bord, ou le jour fermé pour toutes les
 * formules. Les mêmes garde-fous qu'Octobre rose contre qui retiendrait les
 * vélos sans payer : une seule réservation en attente par email et par
 * numéro, et un plafond par adresse.
 */
async function preparerPadelBike(corps: unknown, requete: Request): Promise<Preparation> {
  const analyse = schemaReservationPadel.safeParse(corps);
  if (!analyse.success) {
    return {
      refus: NextResponse.json(
        { erreur: "Formulaire incomplet.", champs: erreursParChamp(analyse.error) },
        { status: 422 },
      ),
    };
  }
  const donnees = analyse.data;

  // Avant l'ouverture, rien ne se réserve en ligne : une page restée
  // ouverte ou un appel direct non plus. Ensuite, le jour.
  const { padel } = await lireReglages();
  // Le prix ou l'horaire a changé dans l'administration depuis que la page
  // l'a affiché : on ne fait payer ni un autre montant ni une autre heure.
  // La page reçoit les réglages du moment et les montre avant un nouvel essai.
  if (
    donnees.attendu &&
    (donnees.attendu.prixXof !== padel.prixXof ||
      donnees.attendu.depart !== padel.depart ||
      donnees.attendu.retour !== padel.retour)
  ) {
    return {
      refus: NextResponse.json(
        {
          erreur:
            "Le prix ou l'horaire de Padel bike vient de changer : vérifiez le nouveau montant, puis payez de nouveau.",
          code: "REGLAGES",
          reglages: padel,
        },
        { status: 409 },
      ),
    };
  }
  const refusDepart = motifRefusPadel(padel, donnees.date);
  if (refusDepart) {
    return {
      refus: NextResponse.json(
        {
          erreur: refusDepart.message,
          code: refusDepart.code,
          ...(refusDepart.code === "DATE" ? { champs: { date: refusDepart.message } } : {}),
        },
        { status: refusDepart.code === "FERME" ? 403 : 422 },
      ),
    };
  }
  // Le nombre de personnes réglé : une page ouverte avant un changement de
  // réglage peut encore proposer l'ancien.
  if (donnees.nombrePersonnes < padel.personnesMin || donnees.nombrePersonnes > padel.personnesMax) {
    const plage =
      padel.personnesMin === padel.personnesMax
        ? `${padel.personnesMin} personnes`
        : `de ${padel.personnesMin} à ${padel.personnesMax} personnes`;
    return {
      refus: NextResponse.json(
        {
          erreur: `Padel bike se réserve pour ${plage}.`,
          code: "GROUPE",
          champs: { nombrePersonnes: `Padel bike se réserve pour ${plage}.` },
        },
        { status: 422 },
      ),
    };
  }
  const bloc = blocPadel(padel);

  const indisponible = paiementIndisponible();
  if (indisponible) return { refus: indisponible };

  // Fermée depuis le tableau de bord, pour tous les jours ou pour ce jour-là.
  if (!padelBikeOuvertEnLigne(await lireOuverture(), donnees.date)) {
    await journaliserRefus({
      code: "COMPLET",
      offre: "padel-bike",
      date: donnees.date,
      heureDebut: bloc.heureDebut,
      heureFin: bloc.heureFin,
      personnes: donnees.nombrePersonnes,
    });
    return {
      refus: NextResponse.json(
        {
          erreur:
            "Padel bike est complet en ligne pour ce jour. Écrivez-nous sur WhatsApp : nous trouvons un autre créneau avec vous.",
          code: "COMPLET",
        },
        { status: 409 },
      ),
    };
  }

  let essais = 0;
  try {
    essais = await depot.compterEssai(`padel-bike:${identifiantAppelant(requete)}`, 60 * 60);
  } catch (erreur) {
    // Compteur injoignable : on n'empêche pas une réservation pour autant.
    console.error("[reservations] compteur Padel bike injoignable", erreur);
  }
  if (essais > INSCRIPTIONS_PAR_HEURE) {
    return {
      refus: NextResponse.json(
        {
          erreur:
            "Trop de réservations depuis cette connexion en une heure. Réessayez plus tard, " +
            "ou écrivez-nous sur WhatsApp : nous réservons pour vous.",
          code: "TROP",
        },
        { status: 429 },
      ),
    };
  }

  // La même personne a déjà une réservation Padel bike qui attend son
  // paiement, quel qu'en soit le jour : elle retient déjà des vélos. On la
  // renvoie vers elle au lieu d'en ouvrir une seconde.
  const email = donnees.client.email.trim().toLowerCase();
  const numero = finDeNumero(donnees.client.telephone);
  const enAttente = (
    await depot.listerReservations({
      statut: "EN_ATTENTE_PAIEMENT",
      depuis: heureAuBenin().date,
      jusqua: ajouterJours(heureAuBenin().date, JOURS_RESERVABLES_PADEL),
      inclureNonPayees: true,
    })
  ).find(
    (r) =>
      r.offre === "padel-bike" &&
      estEnAttente(r) &&
      (r.client.email.toLowerCase() === email || (numero.length === 8 && finDeNumero(r.client.telephone) === numero)),
  );
  if (enAttente) {
    const autreJour =
      enAttente.dateDebut !== donnees.date ? `, pour le ${formatDateAvecJour(enAttente.dateDebut)},` : "";
    return {
      refus: refusEnAttente(
        enAttente,
        `Une réservation à votre nom${autreJour} attend déjà son paiement (${enAttente.reference}).`,
        { email, numero },
      ),
    };
  }

  // Contrôle en amont : un vélo libre par personne sur les heures de la
  // sortie, toutes gammes. La transaction qui écrit attribue les vélos et
  // refait le compte.
  const libres = await depot.velosLibres(donnees.date, bloc.heureDebut, bloc.heureFin, "padel-bike");
  if (libres.length < donnees.nombrePersonnes) {
    await journaliserRefus({
      code: libres.length === 0 ? "COMPLET" : "PLACES",
      offre: "padel-bike",
      date: donnees.date,
      heureDebut: bloc.heureDebut,
      heureFin: bloc.heureFin,
      personnes: donnees.nombrePersonnes,
      places: libres.length,
    });
    return {
      refus: NextResponse.json(
        {
          erreur: messagePlacesManquantes(libres.length),
          code: libres.length === 0 ? "COMPLET" : "PLACES",
          places: libres.length,
        },
        { status: 409 },
      ),
    };
  }

  return {
    demande: {
      offre: "padel-bike",
      nombrePersonnes: donnees.nombrePersonnes,
      dateDebut: donnees.date,
      dateFin: donnees.date,
      // L'heure réglée : le dépôt la relit lui-même au moment d'écrire.
      heureDebut: bloc.heureDebut,
      options: [],
      client: {
        prenom: donnees.client.prenom,
        nom: donnees.client.nom,
        email: donnees.client.email,
        telephone: donnees.client.telephone,
      },
      moyenPaiement: donnees.moyenPaiement,
      message: donnees.message,
      cgvAcceptees: donnees.cgvAcceptees,
    },
  };
}

/* --------------------------------------------- Écriture et encaissement */

async function creerEtEncaisser(demande: DemandeReservation) {
  try {
    const resultat = await depot.creerReservation(demande);

    const { reservation, token } = resultat;

    // Les places d'Octobre rose viennent de baisser : les pages qui les
    // comptent se régénèrent à la visite suivante, sans attendre leur cache.
    // Rien de tout cela ne doit faire échouer une inscription enregistrée.
    if (demande.offre === "octobre-rose") {
      try {
        revalidatePath("/octobre-rose");
        revalidatePath("/produits");
      } catch (erreur) {
        console.warn("[reservations] pages Octobre rose non rafraîchies", erreur);
      }
    }

    const paiement = await encaisser({
      montantXof: reservation.totalXof,
      reference: reservation.reference,
      moyen: demande.moyenPaiement,
      client: demande.client,
    });

    // Sur un aperçu, l'adresse de la branche (base de test) : voir urlDuSite.
    // Le jeton se refait à partir de la référence et du secret de signature
    // (`genererToken`) : chaque chemin qui confirme le paiement, webhook
    // compris, redonne donc ce même lien dans l'email de confirmation.
    const lienSuivi = `${urlDuSite()}/reservation/${token}`;
    const facture = numeroDeFacture(reservation);

    // La réservation vient d'être créée EN ATTENTE DE PAIEMENT : une note
    // technique, invisible dans l'administration, qui retient les vélos le
    // temps du paiement (décision 27). Elle n'est confirmée, et les emails
    // envoyés, que lorsque l'encaissement est réellement abouti :
    //
    //  - en mode démonstration, `encaisser` répond REUSSI tout de suite,
    //    on confirme donc ici ;
    //  - avec SasPay, il répond EN_ATTENTE : la demande vient de partir
    //    sur le téléphone du client, qui doit la valider. La confirmation
    //    viendra ensuite de /api/paiement/saspay (que le navigateur
    //    interroge) ou du webhook, tous deux après vérification du
    //    paiement auprès de SasPay.
    //
    // Confirmer ici sans vérifier reviendrait à donner un vélo à qui
    // n'a pas payé.
    //
    // Tant que le paiement n'est pas validé, aucun email ne part, ni au
    // client ni à Bike Land (décision 27) : le navigateur reçoit le lien de
    // suivi ci-dessous et le montre pendant l'attente.
    let confirmee = false;
    if (paiement.statut === "REUSSI") {
      const resultat = await depot.confirmerPaiement(
        reservation.reference,
        paiement.referenceTransaction,
      );
      confirmee = Boolean(resultat && !resultat.dejaConfirmee);
      if (resultat && !resultat.dejaConfirmee) {
        // Les emails ne doivent jamais faire échouer une réservation
        // déjà enregistrée et payée : on les tente, on journalise.
        await Promise.allSettled([
          envoyerConfirmation(resultat.reservation, lienSuivi),
          envoyerFacture(resultat.reservation, facture, lienSuivi),
          envoyerNotificationAdmin(resultat.reservation),
        ]);
      }
    }

    return NextResponse.json(
      {
        reference: reservation.reference,
        token,
        lienSuivi,
        facture,
        // Le total enregistré, que l'écran d'attente affiche tel quel.
        totalXof: reservation.totalXof,
        confirmee,
        paiement: {
          statut: paiement.statut,
          fournisseur: paiement.fournisseur,
          // Rien de secret ne sort d'ici : seulement l'identifiant du
          // paiement SasPay, dont le navigateur a besoin pour demander
          // où en est la validation sur le téléphone du client.
          suivi: paiement.suivi,
          message: paiement.message,
        },
        modeDemonstration: fournisseurActif() === "demo",
      },
      { status: 201 },
    );
  } catch (erreur) {
    if (erreur instanceof ConflitDisponibiliteError) {
      // Octobre rose : une autre inscription vient de prendre des vélos sur
      // la sortie de ce jour. Le formulaire ajuste le nombre de places qu'il
      // propose pour ce jour-là. À plusieurs sur un vélo choisi : ce qu'il
      // reste de sa gamme à cette heure.
      const sortie = demande.offre === "octobre-rose" ? sortieOctobreRoseDu(demande.dateDebut) : null;
      const creneau = sortie ? creneauOctobreRose(sortie) : null;
      // Réservation par gamme : ce qu'il reste de la gamme sur ce créneau,
      // pour que le tunnel ramène son compteur à ce qui est encore possible.
      // Padel bike : tous les vélos libres sur les heures de la sortie.
      const blocDuPadel = demande.offre === "padel-bike" ? blocPadel((await lireReglages().catch(() => null))?.padel ?? REGLAGES_PADEL_PAR_DEFAUT) : null;
      const heureFin =
        demande.offre === "road-trip"
          ? demande.heureDebut + DUREE_ROAD_TRIP_HEURES
          : blocDuPadel
            ? blocDuPadel.heureFin
            : estSurCommande(demande.offre)
              ? demande.heureDebut + SORTIES_SUR_COMMANDE[demande.offre].dureeHeures
              : demande.heureDebut + (demande.dureeHeures ?? 1);
      const places = creneau
        ? (await depot.velosLibres(creneau.date, creneau.heureDebut, creneau.heureFin, demande.offre).catch(() => null))
            ?.length
        : demande.offre === "padel-bike"
          ? (await depot.velosLibres(demande.dateDebut, demande.heureDebut, heureFin, demande.offre).catch(() => null))
              ?.length
          : demande.gamme
          ? (await depot.velosLibres(demande.dateDebut, demande.heureDebut, heureFin, demande.offre).catch(() => null))?.filter(
              (velo) => velo.gamme === demande.gamme,
            ).length
          : undefined;
      const plusieurs = !creneau && (demande.nombrePersonnes ?? 1) > 1;
      const parPlaces = Boolean(creneau) || demande.offre === "padel-bike";
      const code = parPlaces || (plusieurs && places !== 0) ? "PLACES" : "INDISPONIBLE";
      // Les vélos sont partis entre le contrôle et l'écriture : un refus
      // faute de vélo, comme les autres.
      await journaliserRefus({
        code,
        offre: demande.offre,
        gamme: demande.gamme,
        date: demande.dateDebut,
        heureDebut: creneau ? creneau.heureDebut : demande.heureDebut,
        heureFin: creneau ? creneau.heureFin : heureFin,
        personnes: demande.nombrePersonnes ?? 1,
        places,
      });
      return NextResponse.json(
        {
          erreur: erreur.message,
          code,
          places,
        },
        { status: 409 },
      );
    }
    // Une sortie en groupe réservée sur ces heures entre le contrôle et
    // l'écriture : rien n'a été écrit ni prélevé. Le tunnel recharge ses heures.
    if (erreur instanceof HoraireIndisponibleError) {
      return NextResponse.json({ erreur: erreur.message, code: "HORAIRE" }, { status: 409 });
    }
    // Une durée retirée de la grille entre le contrôle et l'écriture : rien
    // n'a été écrit ni prélevé. La réponse porte la grille du moment.
    if (erreur instanceof DureeNonTarifeeError) {
      return NextResponse.json(
        {
          erreur: MESSAGE_DUREE_RETIREE,
          champs: { dureeHeures: MESSAGE_DUREE_RETIREE },
          locationLibre: (await lireReglages().catch(() => null))?.locationLibre,
        },
        { status: 422 },
      );
    }
    // Un prix introuvable à l'écriture (une gamme qui ne roule pas ce
    // départ, passée entre les contrôles) : le motif, pas une erreur muette.
    if (erreur instanceof TarifIntrouvableError) {
      return NextResponse.json(
        { erreur: erreur.message, code: demande.offre === "road-trip" ? "GAMME" : "TARIF" },
        { status: 409 },
      );
    }
    console.error("[reservations] échec de création", erreur);
    return NextResponse.json(
      { erreur: "La réservation n'a pas pu être enregistrée. Réessayez dans un instant." },
      { status: 500 },
    );
  }
}
