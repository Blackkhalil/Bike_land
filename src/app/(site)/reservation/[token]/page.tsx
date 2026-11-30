import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AideReservation } from "@/components/reservation/AideReservation";
import { AnnulerReservation } from "@/components/reservation/AnnulerReservation";
import { EnvoiWhatsApp } from "@/components/reservation/EnvoiWhatsApp";
import { FormulaireAvis } from "@/components/reservation/FormulaireAvis";
import { PaiementEnAttente } from "@/components/reservation/PaiementEnAttente";
import { OublierDemande } from "@/components/reservation/RepriseDemande";
import { EXPIRATION_PANIER_MINUTES, formatHeure, panierExpire } from "@/data/offres";
import { fournisseurActif } from "@/lib/paiement";
import { VeloIllustration } from "@/components/VeloIllustration";
import { Etiquette, Pastille, Section, TitreSection } from "@/components/ui";
import { velos as catalogue, optionsLocation } from "@/data/catalogue";
import { itineraireOctobreRose } from "@/data/contenus";
import { formatHoraire, sortieDeLaReservation, texteOffertOctobreRose } from "@/data/octobre-rose";
import { formatHeureMinute } from "@/data/reglages";
import { depot } from "@/lib/db";
import { ajouterJours, aujourdhui } from "@/lib/dates";
import { motifDepuisCode } from "@/lib/echecs-paiement";
import {
  formatDate,
  formatDateAvecJour,
  formatXof,
  libelleReglement,
  libelleRemise,
  resumeOffre,
} from "@/lib/format";
import { numeroDeFacture } from "@/lib/facture";
import { site } from "@/lib/site";
import type { StatutReservation } from "@/lib/types";
import { estPayeeEnLigne, lienWhatsAppReservation } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Ma réservation",
  // Le lien est personnel : il ne doit jamais se retrouver dans un index.
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

type Params = Promise<{ token: string }>;
type Recherche = Promise<Record<string, string | string[] | undefined>>;

const libellesStatut: Record<StatutReservation, { texte: string; ton: "succes" | "info" | "alerte" | "neutre" }> = {
  EN_ATTENTE_PAIEMENT: { texte: "En attente de paiement", ton: "alerte" },
  CONFIRMEE: { texte: "Confirmée", ton: "succes" },
  EN_COURS: { texte: "Location en cours", ton: "info" },
  TERMINEE: { texte: "Terminée", ton: "neutre" },
  ANNULEE: { texte: "Annulée", ton: "alerte" },
};

export default async function PageSuiviReservation({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Recherche;
}) {
  const { token } = await params;
  const recherche = await searchParams;

  const reservation = await depot.trouverReservationParToken(decodeURIComponent(token));

  // L'avis déjà laissé, s'il existe : le formulaire s'ouvre alors en
  // modification plutôt que de proposer d'en écrire un second.
  const avis =
    reservation?.statut === "TERMINEE"
      ? await depot.trouverAvisParReference(reservation.reference)
      : null;
  if (!reservation) notFound();

  const ligne = reservation.lignes[0];
  const velo = catalogue.find((v) => v.id === ligne?.veloId);
  // Octobre rose : la sortie remplace le vélo, remis au rassemblement, et
  // s'annonce à la minute près. Celle de son jour, dans la campagne
  // décrite : une inscription d'une campagne passée garde ses heures.
  const sortie = sortieDeLaReservation(reservation);
  const circuit = sortie ? itineraireOctobreRose() : null;
  const points = await depot.listerPointsDeRetrait();
  const point = points.find((p) => p.id === reservation.pointDeRetraitId);

  const statut = libellesStatut[reservation.statut];
  const nouvelle = recherche.nouvelle === "1";
  const facture = numeroDeFacture(reservation);

  // Pourquoi le paiement n'est pas passé, porté par l'adresse depuis le
  // tunnel. Un code inconnu, ou bricolé à la main, ne donne rien : la
  // page affiche alors le bloc de reprise ordinaire, sans diagnostic.
  const diagnostic = motifDepuisCode(
    typeof recherche.echec === "string" ? recherche.echec : null,
  );

  // Réservation créée mais non payée : le vélo reste retenu le temps du
  // panier, après quoi il repart à la vente. On ne propose donc de
  // reprendre le paiement que dans cette fenêtre, au-delà, encaisser
  // reviendrait à vendre un vélo peut-être déjà repris.
  const enAttenteDePaiement = reservation.statut === "EN_ATTENTE_PAIEMENT";
  const delaiDepasse = panierExpire(reservation.creeLe);
  // La relance n'est proposée que si le paiement en ligne est réellement
  // configuré : un bouton qui répondrait 503 serait pire que pas de bouton.
  const relanceProposable =
    enAttenteDePaiement && !delaiDepasse && fournisseurActif() === "saspay";

  // L'annulation reste gratuite jusqu'à 72 h avant le départ (cf. CGV).
  const limiteAnnulationGratuite = ajouterJours(reservation.dateDebut, -3);
  const annulable = reservation.statut === "CONFIRMEE" && reservation.dateDebut > aujourdhui();
  const gratuite = aujourdhui() <= limiteAnnulationGratuite;

  return (
    <Section fond="sable" className="pb-24 pt-32 sm:pt-40">
      {/* Payée, annulée ou hors délai : l'onglet n'a plus de demande à
          reprendre (« Reprendre ma demande » des pages de réservation). */}
      {!(enAttenteDePaiement && !delaiDepasse) && <OublierDemande reference={reservation.reference} />}

      {/* Le bandeau d'accueil ne doit annoncer une confirmation que si
          elle a réellement eu lieu : une réservation encore impayée n'a
          déclenché ni email de confirmation ni facture. */}
      {nouvelle && !enAttenteDePaiement && (
        <div className="mb-10 rounded-[var(--radius-carte)] border border-vert-lagune/55 bg-vert-lagune/10 px-6 py-5">
          <p className="font-display text-[1.1rem] font-bold uppercase text-vert-lagune">
            C&apos;est réservé
          </p>
          <p className="mt-2 text-[0.92rem] leading-relaxed text-vert-lagune">
            Un email de confirmation et votre facture {facture} viennent de partir vers{" "}
            {reservation.client.email}. Gardez ce lien&nbsp;: il vous donne accès à votre réservation
            à tout moment, sans mot de passe.
          </p>
        </div>
      )}

      {/* Une réservation payée en ligne, à venir : le client la reçoit sur
          WhatsApp, d'office juste après le paiement, puis d'un bouton. Pas
          pour une vente au comptoir, réglée en espèces face à l'équipe. */}
      {reservation.statut === "CONFIRMEE" && estPayeeEnLigne(reservation) && (
        <EnvoiWhatsApp
          lien={lienWhatsAppReservation(reservation, `${site.url}/reservation/${token}`)}
          reference={reservation.reference}
          automatique={nouvelle}
        />
      )}

      {relanceProposable && (
        <PaiementEnAttente
          token={token}
          montantXof={reservation.totalXof}
          moyenInitial={
            reservation.paiements.find((paiement) => !paiement.estCaution)?.moyen
          }
          telephoneInitial={reservation.client.telephone}
          diagnostic={diagnostic}
          places={reservation.offre === "octobre-rose" || reservation.offre === "padel-bike"}
        />
      )}

      {enAttenteDePaiement && delaiDepasse && (
        <div className="mb-10 rounded-[var(--radius-carte)] border-l-4 border-orange-signal bg-orange-signal/10 px-6 py-5">
          <p className="font-display text-[1.1rem] font-bold uppercase">Délai de paiement dépassé</p>
          <p className="mt-2 text-[0.92rem] leading-relaxed">
            Cette réservation n&apos;a pas été réglée dans les {EXPIRATION_PANIER_MINUTES} minutes&nbsp;:
            {reservation.offre === "padel-bike"
              ? " les places sont reparties à la réservation. Réservez de nouveau sur la page Padel bike, ou "
              : reservation.offre === "octobre-rose"
              ? " les places sont reparties à l'inscription. Inscrivez-vous de nouveau sur la page Octobre rose, ou "
              : " le vélo est reparti à la réservation. Reprenez une réservation depuis le catalogue, ou "}
            appelez-nous au <span className="whitespace-nowrap">{site.telephone}</span>.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Etiquette>Réservation {reservation.reference}</Etiquette>
        <Pastille ton={statut.ton}>{statut.texte}</Pastille>
      </div>

      <TitreSection as="h1" className="mt-6">
        Bonjour {reservation.client.prenom}
      </TitreSection>

      <div className="mt-12 grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {sortie ? (
            /* La sortie Octobre rose */
            <div className="rounded-[var(--radius-bloc)] bg-rose-octobre p-6 text-noir-piste">
              <p className="etiquette">Octobre rose</p>
              <p className="mt-2 font-display text-[1.35rem] font-extrabold uppercase leading-none">
                {resumeOffre(reservation)}
              </p>
              <dl className="mt-4 space-y-1.5 text-[0.92rem]">
                <div>
                  <dt className="inline font-semibold">Dress code&nbsp;:</dt>{" "}
                  <dd className="inline">{sortie.tenue}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Compris&nbsp;:</dt>{" "}
                  <dd className="inline">vélo et casque remis au rassemblement</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Offert à chacun&nbsp;:</dt>{" "}
                  <dd className="inline">{texteOffertOctobreRose()}</dd>
                </div>
              </dl>
              {circuit && (
                <Link
                  href={`/itineraires/${circuit.slug}`}
                  className="lien-souligne mt-3 inline-block text-[0.88rem] font-semibold"
                >
                  L&apos;itinéraire&nbsp;: {circuit.titre.charAt(0).toLowerCase() + circuit.titre.slice(1)}
                </Link>
              )}
            </div>
          ) : (
          /* Le vélo réservé */
          <div className="flex flex-wrap items-center gap-6 rounded-[var(--radius-bloc)] bg-white p-6">
            {velo && (
              <div
                className="grid h-28 w-40 shrink-0 place-items-center rounded-[var(--radius-bouton)] px-3"
                style={{ background: velo.teintes[1] }}
              >
                <VeloIllustration categorie={velo.categorie} teintes={velo.teintes} className="w-full" />
              </div>
            )}
            <div className="min-w-[10rem] flex-1">
              <p className="font-display text-[1.35rem] font-extrabold uppercase leading-none">
                {ligne?.veloNom}
              </p>
              {/* À plusieurs, un vélo par personne : les autres de la gamme. */}
              {reservation.lignes.length > 1 && (
                <p className="mt-1.5 text-[0.88rem] font-semibold">
                  et&nbsp;{reservation.lignes
                    .slice(1)
                    .map((autre) => autre.veloNom)
                    .join(", ")}
                </p>
              )}
              <p className="mt-2 text-[0.9rem] text-gris-cadre">
                {resumeOffre(reservation)}
              </p>
              {ligne && (
                <Link
                  href={`/velos/${ligne.veloSlug}`}
                  className="lien-souligne cible-elargie mt-2 inline-block text-[0.82rem] font-semibold text-orange-sourd"
                >
                  Revoir la fiche du vélo
                </Link>
              )}
            </div>
          </div>
          )}

          {/* Le créneau. Une sortie tient dans la journée : ce qui
              change d'une réservation à l'autre, c'est l'heure. */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-[var(--radius-carte)] bg-white p-6">
              <p className="etiquette opacity-75">{sortie ? "Rassemblement" : "Départ"}</p>
              <p className="mt-2 font-display text-[1.1rem] font-bold capitalize leading-tight">
                {formatDateAvecJour(reservation.dateDebut)}
              </p>
              <p className="mt-2 font-display text-[1.35rem] font-extrabold tabular-nums text-orange-sourd">
                {sortie
                  ? formatHoraire(sortie.rassemblement)
                  : reservation.horaire
                    ? formatHeureMinute(reservation.horaire.depart)
                    : formatHeure(reservation.heureDebut)}
              </p>
              {sortie ? (
                <p className="mt-2 text-[0.85rem] text-gris-cadre">
                  Le groupe part à {formatHoraire(sortie.depart)}, à l&apos;heure.
                </p>
              ) : (
                // Une location libre a ses heures, dites juste au-dessus : les
                // horaires généraux du point n'y ajoutent qu'une contradiction
                // (un départ à 7 h le samedi, « 8 h - 22 h » dessous).
                point &&
                reservation.offre !== "location-libre" && (
                  <p className="mt-2 text-[0.85rem] text-gris-cadre">{point.horaires}</p>
                )
              )}
            </div>
            <div className="rounded-[var(--radius-carte)] bg-white p-6">
              <p className="etiquette opacity-75">{sortie ? "Retour" : "Retour du vélo"}</p>
              <p className="mt-2 font-display text-[1.1rem] font-bold capitalize leading-tight">
                {formatDateAvecJour(reservation.dateFin)}
              </p>
              <p className="mt-2 font-display text-[1.35rem] font-extrabold tabular-nums text-orange-sourd">
                {sortie
                  ? `vers ${formatHoraire(sortie.retour)}`
                  : reservation.horaire
                    ? `vers ${formatHeureMinute(reservation.horaire.retour)}`
                    : formatHeure(reservation.heureFin)}
              </p>
              <p className="mt-2 text-[0.85rem] text-gris-cadre">
                {sortie
                  ? "Au point de départ, où les vélos sont rendus."
                  : "Merci d'être à l'heure\u00a0: le vélo peut être attendu juste après."}
              </p>
            </div>
          </div>

          {point && (
            <div className="mt-6 rounded-[var(--radius-carte)] bg-white p-6">
              <p className="etiquette opacity-75">Point de départ</p>
              <p className="mt-2 font-semibold">{point.nom}</p>
              <p className="mt-1 text-[0.9rem] text-gris-cadre">
                {point.adresse}, {point.ville}
              </p>
              <p className="mt-3 text-[0.85rem] text-gris-cadre">
                Une question sur place&nbsp;? Appelez le{" "}
                <a href={`tel:${site.telephoneLien}`} className="lien-souligne whitespace-nowrap font-semibold text-orange-sourd">
                  {site.telephone}
                </a>
                .
              </p>
            </div>
          )}

          {reservation.options.length > 0 && (
            <div className="mt-6 rounded-[var(--radius-carte)] bg-white p-6">
              <p className="etiquette opacity-75">Options retenues</p>
              <ul className="mt-3 space-y-2 text-[0.9rem]">
                {reservation.options.map((option) => {
                  const detail = optionsLocation.find((o) => o.code === option.code);
                  return (
                    <li key={option.code} className="flex justify-between gap-4 border-b border-noir-piste/10 pb-2">
                      <span>
                        {option.libelle}
                        {option.quantite > 1 && ` × ${option.quantite}`}
                        {detail && (
                          <span className="block text-[0.78rem] text-gris-cadre">{detail.description}</span>
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatXof(option.prixXof)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* La sortie est faite : on peut la noter. Le formulaire
              n'apparaît pas avant, on ne note pas ce qu'on n'a pas vécu. */}
          {/* Pas d'avis sur Octobre rose : le vélo, attribué, n'a pas été choisi. */}
          {reservation.statut === "TERMINEE" && reservation.offre !== "octobre-rose" && (
            <FormulaireAvis
              token={decodeURIComponent(token)}
              noteExistante={avis?.note}
              titreExistant={avis?.titre}
              commentaireExistant={avis?.commentaire}
              dejaPublie={avis?.publie}
            />
          )}

          {annulable && (
            <div className="mt-6">
              <AnnulerReservation
                reference={reservation.reference}
                token={decodeURIComponent(token)}
                gratuite={gratuite}
                dateLimite={formatDate(limiteAnnulationGratuite)}
              />
            </div>
          )}

          <AideReservation variante="carte" className="mt-8" />
        </div>

        {/* Facture */}
        <aside className="lg:col-span-5">
          <div id="facture" className="rounded-[var(--radius-bloc)] bg-white p-6 lg:sticky lg:top-24">
            <div className="flex items-baseline justify-between gap-4">
              <p className="etiquette opacity-75">Facture</p>
              <p className="font-display text-[0.9rem] font-bold">{facture}</p>
            </div>

            <dl className="mt-5 space-y-2.5 text-[0.88rem]">
              <div className="flex justify-between gap-4">
                <dt className="text-gris-cadre">{resumeOffre(reservation)}</dt>
                <dd className="shrink-0 whitespace-nowrap tabular-nums">{formatXof(reservation.sousTotalXof)}</dd>
              </div>
              {reservation.remiseXof > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-gris-cadre">{libelleRemise(reservation)}</dt>
                  <dd className="shrink-0 whitespace-nowrap tabular-nums text-vert-lagune">− {formatXof(reservation.remiseXof)}</dd>
                </div>
              )}
              {reservation.optionsXof > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-gris-cadre">Options</dt>
                  <dd className="shrink-0 whitespace-nowrap tabular-nums">{formatXof(reservation.optionsXof)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t border-noir-piste/12 pt-3 font-display text-[1.05rem] font-bold">
                <dt>Total réglé</dt>
                <dd className="shrink-0 whitespace-nowrap tabular-nums">{formatXof(reservation.totalXof)}</dd>
              </div>
            </dl>

            {reservation.paiements.length > 0 && (
              <ul className="mt-5 space-y-1.5 border-t border-noir-piste/12 pt-4 text-[0.8rem] text-gris-cadre">
                {reservation.paiements.map((paiement) => (
                  <li key={paiement.id} className="flex justify-between gap-3">
                    <span>
                      {paiement.estCaution ? "Caution" : "Paiement"} · {libelleReglement(paiement.moyen)}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatXof(paiement.montantXof)}
                      {paiement.statut === "REMBOURSE" && " (rendue)"}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {reservation.cautionXof > 0 && (
              <p className="mt-4 text-[0.78rem] leading-relaxed text-gris-cadre">
                La caution de {formatXof(reservation.cautionXof)} est remise en espèces au départ
                et vous est rendue à la restitution du vélo, après contrôle. Elle n&apos;est pas
                comprise dans le montant réglé.
              </p>
            )}

            <p className="mt-5 border-t border-noir-piste/12 pt-4 text-[0.78rem] leading-relaxed text-gris-cadre">
              Facture émise le {formatDate(reservation.confirmeLe ?? reservation.creeLe)} par{" "}
              {site.nom}, {site.adresse.ville}, {site.adresse.pays}. Montants en francs CFA (XOF).
            </p>
          </div>
        </aside>
      </div>
    </Section>
  );
}
