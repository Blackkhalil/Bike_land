import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BoutonChatGroupe } from "@/components/offres-groupe/BoutonChatGroupe";
import { TunnelReservation } from "@/components/reservation/TunnelReservation";
import { Section, TitreSection } from "@/components/ui";
import { optionsLocation } from "@/data/catalogue";
import {
  creneauDuJour,
  CRENEAUX_ROAD_TRIP,
  creneauxDisponibles,
  departsComplets,
  DUREE_ROAD_TRIP_HEURES,
  GAMMES,
  locationLibreEnLigne,
  motifRoadTripGamme,
  roadTripPossible,
  sortieEncadreeDe,
  SUITE_LOCATION_LIBRE_FERMEE,
  TITRE_LOCATION_LIBRE_FERMEE,
  velosEnEtatDe,
} from "@/data/offres";
import { MESSAGES_WHATSAPP } from "@/data/produits";
import type { CodeOffre } from "@/lib/types";
import { depot } from "@/lib/db";
import { aujourdhui, estDateISOValide } from "@/lib/dates";
import { departsDeLaGamme, heuresDuJourEnLigne, lireOuverture, motifDeRefus } from "@/lib/ouverture";
import { lireReglages } from "@/lib/reglages";
import { formatDate } from "@/lib/format";
import { offresGroupeEnVente } from "@/lib/offres-groupe/vitrine";
import { lienWhatsApp, site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Réserver",
  description: "Finalisez votre réservation Bike Land en trois étapes, sans créer de compte.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type Recherche = Promise<Record<string, string | string[] | undefined>>;

export default async function PageReservation({ searchParams }: { searchParams: Recherche }) {
  const parametres = await searchParams;

  // La gamme choisie (« premium »). Un ancien lien porte encore un vélo
  // précis (?velo=) : il mène à la gamme de ce vélo, qu'on réserve comme les
  // autres, sans vélo choisi.
  const segmentGamme = typeof parametres.gamme === "string" ? parametres.gamme : null;
  const slug = typeof parametres.velo === "string" ? parametres.velo : null;
  // L'offre vient de l'URL mais n'est jamais crue sur parole : le prix
  // est recalcule cote serveur a la creation, et la validation Zod
  // refuse toute duree hors grille.
  const offre: CodeOffre = parametres.offre === "location-libre" ? "location-libre" : "road-trip";
  const heuresBrutes = Number(parametres.heures);
  const dureeDemandee = Number.isInteger(heuresBrutes) ? heuresBrutes : 2;
  const personnesBrutes = Number(parametres.personnes);
  const nombrePersonnes =
    Number.isInteger(personnesBrutes) && personnesBrutes > 0 ? Math.min(personnesBrutes, 12) : 1;

  const debut = typeof parametres.debut === "string" ? parametres.debut : null;
  const fin = typeof parametres.fin === "string" ? parametres.fin : null;

  // Sans période valide, il n'y a rien à réserver : on renvoie au catalogue
  // plutôt que d'afficher un tunnel vide.
  if (
    (!segmentGamme && !slug) ||
    !debut ||
    !fin ||
    !estDateISOValide(debut) ||
    !estDateISOValide(fin) ||
    debut > fin ||
    debut < aujourdhui()
  ) {
    redirect("/velos");
  }

  // Les créneaux encadrés se calculent ici, sur le serveur : le tunnel
  // est un composant client, et y appeler `new Date()` donnerait une
  // valeur différente de celle du rendu serveur.
  const maintenant = new Date();
  const [ouverture, reglages] = await Promise.all([lireOuverture(), lireReglages()]);
  // La location libre en ligne, fermée depuis le tableau de bord : le
  // tunnel ne la propose plus, un lien vers elle mène à l'explication.
  const locationLibre = locationLibreEnLigne(ouverture);

  const veloDuLien = !segmentGamme && slug ? await depot.trouverVeloParSlug(slug) : null;
  const codeGamme = segmentGamme?.toUpperCase() ?? veloDuLien?.gamme;
  const gamme = GAMMES.find((entree) => entree.code === codeGamme);
  if (!gamme) redirect("/velos");

  // Les heures de location libre du jour, d'après les heures réglées et les
  // sorties en groupe déjà réservées (le week-end, dès 7 h tant qu'aucune
  // n'est réservée ce matin-là), pour les durées que la grille réglée
  // propose dans la gamme. Le tunnel les reçoit, puis les redemande.
  const heuresDuJour = await heuresDuJourEnLigne(debut, gamme.code, maintenant, ouverture);
  const departsPour = (heures: number) => heuresDuJour.parDuree[String(heures)] ?? [];
  // La durée demandée, si la grille réglée la propose dans la gamme ; sinon
  // la première qu'elle propose.
  const dureesGamme = reglages.locationLibre.grille[gamme.code].map((palier) => palier.heures);
  const dureeHeures = dureesGamme.includes(dureeDemandee) ? dureeDemandee : (dureesGamme[0] ?? dureeDemandee);

  // Heure de départ. Le road trip part au créneau encadré ; la location
  // libre accepte l'heure passée dans l'URL, à condition qu'elle soit
  // proposée ce jour-là pour cette durée.
  const heureBrute = Number(parametres.heure);
  const departsPossibles = departsPour(dureeHeures);
  const heureDebut =
    offre === "road-trip"
      ? CRENEAUX_ROAD_TRIP[0].heureDebut
      : departsPossibles.includes(heureBrute)
        ? heureBrute
        : (departsPossibles[0] ?? CRENEAUX_ROAD_TRIP[0].heureDebut);
  // Offres de groupe ouvertes (décision 1) : le road trip par gamme et
  // Gbashi bike sur commande passent au chatbot. Coupé : le tunnel d'avant.
  const enGroupe = (await offresGroupeEnVente(ouverture)) !== null;
  const creneaux = enGroupe ? [] : creneauxDisponibles(maintenant, ouverture);
  // Les départs fermés depuis l'admin s'affichent « Sold out », sans se réserver.
  const complets = enGroupe ? [] : departsComplets(maintenant, ouverture);
  // Un jour fermé depuis l'admin, arrivé par un lien ou une page restée
  // ouverte : on le dit tout de suite, plutôt qu'au moment de payer.
  const refusLocation =
    offre === "location-libre"
      ? motifDeRefus(ouverture, { offre, dateDebut: debut, dateFin: fin, heureDebut })
      : null;

  const [points, parc, departs] = await Promise.all([
    depot.listerPointsDeRetrait(),
    depot.listerVelos(),
    // Un départ encadré où tous les vélos de la gamme sont pris s'affiche
    // « Sold out » dans le tunnel, comme un départ fermé depuis l'admin.
    departsDeLaGamme(gamme.code, creneaux, complets),
  ]);

  // Reste-t-il un vélo de la gamme sur ce créneau ? Le tunnel recompte
  // ensuite à chaque changement d'heure, et l'écriture tranche. La formule
  // compte : une location libre rentre avant le départ d'un groupe, le délai réglé.
  const gammeLibreA = async (heure: number, duree: number) =>
    (await depot.velosLibres(debut, heure, heure + duree, offre)).some((velo) => velo.gamme === gamme.code);

  // Le road trip part à son créneau. La location libre garde l'heure
  // demandée si un vélo de la gamme y est libre, sinon la première heure
  // du jour où il en reste un : une gamme pleine à 8 h ne doit pas fermer
  // une journée encore libre l'après-midi. Le jour n'est complet que si
  // aucune heure ne l'est, pour la durée demandée comme pour la plus
  // courte de la grille : le calendrier, lui, compte heure par heure.
  let heureRetenue = heureDebut;
  let dureeRetenue = dureeHeures;
  let disponible = false;
  // Gbashi bike, le dimanche, se commande sur WhatsApp : un lien vers ce
  // départ (page restée ouverte, ancien lien) mène au numéro, pas au
  // tunnel. Le serveur le refuserait de toute façon.
  const departDuJour = offre === "road-trip" ? creneauDuJour(debut) : undefined;
  const surCommande = departDuJour && !departDuJour.enLigne ? departDuJour : undefined;
  // Le road trip du samedi se roule en Premium ou Prestige : un lien vers
  // ce départ pour le Classique (page restée ouverte, ancien lien) mène à
  // l'explication, pas au tunnel.
  // Seulement un jour de départ : un autre jour (ancien lien sans formule),
  // le tunnel propose lui-même les départs de la gamme.
  // Offres de groupe ouvertes : un ancien lien vers le road trip par gamme
  // mène au road trip en groupe, avec le chatbot (décision 1).
  const roadTripRemplace = enGroupe && offre === "road-trip" && !surCommande;
  const horsGamme =
    !roadTripRemplace && offre === "road-trip" && creneauDuJour(debut)
      ? motifRoadTripGamme(gamme.code, debut, locationLibre)
      : null;
  if (surCommande || horsGamme || roadTripRemplace) {
    disponible = false;
  } else if (offre === "road-trip") {
    disponible = await gammeLibreA(heureDebut, DUREE_ROAD_TRIP_HEURES);
  } else {
    const candidates = [heureDebut, ...departsPossibles.filter((heure) => heure !== heureDebut)];
    for (const heure of candidates) {
      if (await gammeLibreA(heure, dureeHeures)) {
        heureRetenue = heure;
        disponible = true;
        break;
      }
    }
    const plusCourte = reglages.locationLibre.grille[gamme.code][0]?.heures ?? dureeHeures;
    if (!disponible && plusCourte < dureeHeures) {
      for (const heure of departsPour(plusCourte)) {
        if (await gammeLibreA(heure, plusCourte)) {
          heureRetenue = heure;
          dureeRetenue = plusCourte;
          disponible = true;
          break;
        }
      }
    }
  }
  // Pas plus de personnes que de vélos de la gamme en état de rouler : une
  // seule pour le Prestige, exemplaire unique.
  const enEtat = parc.filter(
    (velo) => velo.gamme === gamme.code && velo.statut !== "MAINTENANCE" && velo.statut !== "RETIRE",
  );
  const personnesMax = Math.max(1, enEtat.length);
  // Un vélo de la gamme pour l'image d'en-tête du tunnel : celui du lien
  // s'il y en a un, sinon le premier qui a une photo.
  const apercu = veloDuLien ?? enEtat.find((velo) => velo.photo) ?? enEtat[0];
  const lienGamme = `/reserver/${gamme.code.toLowerCase()}`;

  // La location libre en ligne fermée : un lien vers elle mène à
  // l'explication. Un road trip que la gamme ne roule pas en ce moment (le
  // tunnel retomberait sur la location libre) le dit, lui, sans parler de la
  // location libre. Le road trip de la gamme reste au tunnel.
  const roadTripAuTunnel =
    offre === "road-trip" &&
    sortieEncadreeDe(gamme.code, personnesMax) !== null &&
    departs.creneaux.length + departs.complets.length > 0;
  const locationLibreFermee = !locationLibre && offre !== "road-trip";
  const roadTripIntrouvable =
    !locationLibre && offre === "road-trip" && !surCommande && !horsGamme && !roadTripRemplace && !roadTripAuTunnel;

  const optionsDemandees = (
    Array.isArray(parametres.option) ? parametres.option : parametres.option ? [parametres.option] : []
  ).filter((code) => optionsLocation.some((option) => option.code === code));

  return (
    <Section fond="craie" className="pb-24 pt-32 sm:pt-40">
      <TitreSection as="h1">
        Plus que quelques minutes
      </TitreSection>

      {locationLibreFermee || roadTripIntrouvable ? (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">
            {roadTripIntrouvable ? `Pas de road trip en ${gamme.nom} pour le moment` : TITRE_LOCATION_LIBRE_FERMEE}
          </p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            {roadTripIntrouvable
              ? `Aucun départ de road trip ne se réserve en ${gamme.nom} en ce moment. Nos autres sorties vous attendent.`
              : SUITE_LOCATION_LIBRE_FERMEE}{" "}
            Aucun montant n&apos;a été prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {enGroupe && (
              <BoutonChatGroupe variante="sombre">Réserver en groupe</BoutonChatGroupe>
            )}
            <Link
              href="/produits"
              className={
                enGroupe
                  ? "inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
                  : "inline-flex rounded-full bg-noir-piste px-6 py-3 text-sm font-semibold text-craie"
              }
            >
              Voir nos sorties
            </Link>
          </div>
        </div>
      ) : refusLocation ? (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">Ce jour est complet</p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            Toutes les places du {formatDate(debut)} sont prises. Aucun montant n&apos;a été
            prélevé.
          </p>
          <Link
            href={lienGamme}
            className="mt-6 inline-flex rounded-full bg-noir-piste px-6 py-3 text-sm font-semibold text-craie"
          >
            Choisir une autre date
          </Link>
        </div>
      ) : surCommande && enGroupe ? (
        // Gbashi Bike repasse en ligne, sur réservation, avec le chatbot (décision 1).
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">Gbashi Bike se réserve avec notre assistant</p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            Il se réserve maintenant en ligne, pour tout le groupe&nbsp;: notre assistant vous demande votre
            dimanche et vos vélos, calcule le prix et vous fait payer en Mobile Money. Aucun montant n&apos;a
            été prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <BoutonChatGroupe offre="gbashi-groupe" variante="sombre">
              Réserver Gbashi Bike
            </BoutonChatGroupe>
            {/* La location libre fermée en ligne : la page de la gamme n'aurait rien à réserver. */}
            {locationLibre && (
              <Link
                href={lienGamme}
                className="inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
              >
                Réserver un vélo {gamme.nom}
              </Link>
            )}
          </div>
        </div>
      ) : roadTripRemplace ? (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">Le road trip se réserve maintenant en groupe</p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            Il ne se réserve plus par gamme&nbsp;: le road trip en groupe roule sur toute notre gamme de vélos.
            Notre assistant calcule le prix de votre groupe et réserve avec vous. Aucun montant n&apos;a été
            prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <BoutonChatGroupe offre="road-trip-groupe" variante="sombre">
              Road trip en groupe
            </BoutonChatGroupe>
            {/* La location libre fermée en ligne : plus de vélo à l'heure à proposer. */}
            {locationLibre && (
              <Link
                href={lienGamme}
                className="inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
              >
                Louer un vélo {gamme.nom} à l&apos;heure
              </Link>
            )}
          </div>
        </div>
      ) : surCommande ? (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">
            {surCommande.produit ?? "Ce départ"} se commande sur WhatsApp
          </p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            Il ne se réserve plus en ligne&nbsp;: écrivez-nous au{" "}
            <span className="whitespace-nowrap font-semibold text-noir-piste">{site.whatsapp[1].numero}</span>,
            avec le jour choisi et le nombre de personnes, et nous organisons votre sortie. Aucun
            montant n&apos;a été prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href={lienWhatsApp(`${MESSAGES_WHATSAPP.gbashiBike} Jour souhaité : le ${formatDate(debut)}.`)}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex rounded-full bg-noir-piste px-6 py-3 text-sm font-semibold text-craie"
            >
              Commander sur WhatsApp
            </a>
            {locationLibre && (
              <Link
                href={lienGamme}
                className="inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
              >
                Réserver un vélo {gamme.nom}
              </Link>
            )}
          </div>
        </div>
      ) : horsGamme ? (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">Pas de road trip en {gamme.nom} ce jour-là</p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            {horsGamme} Aucun montant n&apos;a été prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {/* Tout droit vers le tunnel de ce départ, dans une gamme qui le
                roule et qui a assez de vélos en état pour un groupe. */}
            {GAMMES.filter(
              (autre) =>
                roadTripPossible(autre.code, debut) &&
                sortieEncadreeDe(autre.code, velosEnEtatDe(autre.code, parc)) !== null,
            ).map((autre, index) => (
              <Link
                key={autre.code}
                href={`/reservation?gamme=${autre.code.toLowerCase()}&offre=road-trip&debut=${debut}&fin=${debut}&heure=${heureDebut}`}
                className={
                  index === 0
                    ? "inline-flex rounded-full bg-noir-piste px-6 py-3 text-sm font-semibold text-craie"
                    : "inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
                }
              >
                Road trip en {autre.nom}
              </Link>
            ))}
            {/* Fermée en ligne, la location libre n'est plus une solution : les sorties le sont. */}
            <Link
              href={locationLibre ? `${lienGamme}?debut=${debut}` : "/produits"}
              className="inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
            >
              {locationLibre ? `Rester en ${gamme.nom}` : "Voir nos sorties"}
            </Link>
          </div>
        </div>
      ) : disponible ? (
        <div className="mt-12">
          <TunnelReservation
            gamme={gamme.code}
            apercu={apercu}
            point={points.find((point) => point.id === apercu?.pointDeRetraitId)}
            offre={offre}
            dureeHeures={dureeRetenue}
            nombrePersonnes={Math.min(nombrePersonnes, personnesMax)}
            personnesMax={personnesMax}
            dateDebut={debut}
            heureDebut={heureRetenue}
            creneaux={departs.creneaux}
            complets={departs.complets}
            instant={maintenant.getTime()}
            optionsInitiales={optionsDemandees}
            roadTripEnGroupe={enGroupe}
            heuresInitiales={heuresDuJour}
            locationLibre={locationLibre}
            reglages={reglages}
          />
        </div>
      ) : (
        <div className="mt-12 max-w-xl rounded-[var(--radius-bloc)] bg-white p-8">
          <p className="titre-editorial text-[1.4rem]">Plus de vélo {gamme.nom} libre</p>
          <p className="mt-4 text-[0.95rem] leading-relaxed text-gris-cadre">
            Tous les vélos {gamme.nom} sont pris {offre === "road-trip" ? "sur ce départ" : "ce jour-là"}.
            Choisissez {offre === "road-trip" ? "un autre départ" : "un autre jour"}, ou une autre gamme.
            Aucun montant n&apos;a été prélevé.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href={lienGamme}
              className="inline-flex rounded-full bg-noir-piste px-6 py-3 text-sm font-semibold text-craie"
            >
              {offre === "road-trip" ? "Choisir un autre départ" : "Choisir un autre jour"}
            </Link>
            <Link
              href="/velos"
              className="inline-flex rounded-full border border-noir-piste/30 px-6 py-3 text-sm font-semibold text-noir-piste"
            >
              Voir les autres gammes
            </Link>
          </div>
        </div>
      )}
    </Section>
  );
}
