import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Fragment } from "react";

import { BoutonFiltrer } from "@/components/admin/BoutonFiltrer";
import { CalendrierParc } from "@/components/admin/CalendrierParc";
import { Pastille } from "@/components/ui";
import { SaisieRetard } from "@/components/admin/SaisieRetard";
import { estOffreGroupe, GAMMES } from "@/data/offres";
import { lireReglagesOffres } from "@/lib/reglages-offres";
import { estVenteEspeces, paiementARembourser, paiementPrincipal, seulementPayees } from "@/lib/reservations";
import { exigerSessionAdmin } from "@/lib/admin";
import { depot } from "@/lib/db";
import { aujourdhui } from "@/lib/dates";
import { formatDate, formatPlageReservation, formatXof, resumeOffre } from "@/lib/format";
import type { Reservation, StatutReservation } from "@/lib/types";

export const metadata: Metadata = { title: "Réservations" };

const tons: Record<StatutReservation, "succes" | "info" | "alerte" | "neutre"> = {
  EN_ATTENTE_PAIEMENT: "alerte",
  CONFIRMEE: "succes",
  EN_COURS: "info",
  TERMINEE: "neutre",
  ANNULEE: "alerte",
};

// Une réservation encore « en attente de paiement » n'apparaît ici que si un
// paiement est arrivé trop tard pour elle : il est à rendre. Les demandes
// jamais payées, elles, n'apparaissent pas (décision 27).
const libelles: Record<StatutReservation, string> = {
  EN_ATTENTE_PAIEMENT: "À rembourser",
  CONFIRMEE: "Confirmée",
  EN_COURS: "En cours",
  TERMINEE: "Terminée",
  ANNULEE: "Annulée",
};

type Recherche = Promise<Record<string, string | string[] | undefined>>;

/**
 * Toutes les réservations, avec le mouvement du jour en tête.
 *
 * L'écran s'ouvre sur ce qui est en attente d'un geste, vélos à remettre,
 * vélos à récupérer, puis déroule le calendrier du parc et la liste
 * complète, filtrable.
 *
 * La recherche couvre la référence, le client, l'email **et le nom du
 * vélo** : c'est ce dernier que vise le lien « Historique des sorties »
 * depuis la fiche d'une machine, qui sans cela ne renvoyait jamais rien.
 *
 * La colonne « Formule » a remplacé l'ancienne « Période » : les dates de
 * début et de fin sont toujours les mêmes, alors que la formule et son
 * dimensionnement, participants ou heures, distinguent réellement deux
 * réservations.
 *
 * La fiche d'une réservation s'ouvre en tête de page (« ?detail=BL-… »),
 * depuis la liste ou la sortie du jour : le client à appeler, la sortie, et
 * pour une offre de groupe ce que le calcul a donné et les minutes de
 * retard au retour.
 */
export default async function PageReservationsAdmin({ searchParams }: { searchParams: Recherche }) {
  await exigerSessionAdmin();
  const parametres = await searchParams;
  const recherche = typeof parametres.reference === "string" ? parametres.reference.trim() : "";
  const filtreStatut = typeof parametres.statut === "string" ? parametres.statut : "";
  // La fiche d'une réservation, ouverte en tête de page : « ?detail=BL-… ».
  const detail = typeof parametres.detail === "string" ? parametres.detail.trim().toUpperCase() : "";

  const [reservations, velos] = await Promise.all([
    depot.listerReservations(),
    depot.listerVelos(),
  ]);

  const jour = aujourdhui();
  const fiche = detail ? (reservations.find((r) => r.reference.toUpperCase() === detail) ?? null) : null;
  // La règle de retard du moment, pour la fiche d'une offre de groupe ; rien
  // quand les réglages ne se lisent plus (la saisie est alors bloquée).
  const regleRetard =
    fiche && estOffreGroupe(fiche.offre)
      ? await lireReglagesOffres()
          .then((lecture) => (lecture.source === "illisible" ? null : lecture.reglages.retard))
          .catch(() => null)
      : null;
  /** Le lien qui ouvre la fiche d'une réservation, filtres gardés. */
  const lienFiche = (reference: string) => {
    const suite = new URLSearchParams();
    if (recherche) suite.set("reference", recherche);
    if (filtreStatut) suite.set("statut", filtreStatut);
    suite.set("detail", reference);
    return `/admin/reservations?${suite.toString()}`;
  };
  const lienSansFiche = (() => {
    const suite = new URLSearchParams();
    if (recherche) suite.set("reference", recherche);
    if (filtreStatut) suite.set("statut", filtreStatut);
    const texte = suite.toString();
    return texte ? `/admin/reservations?${texte}` : "/admin/reservations";
  })();

  // Les départs et retours du jour d'abord : c'est ce que l'exploitant
  // consulte en ouvrant l'atelier le matin. Comme sur la fiche du jour et
  // le tableau de bord, on se fie à l'état et non aux dates : un vélo déjà
  // remis n'est plus à remettre.
  const actives = seulementPayees(reservations);
  // Une demande que le client n'a pas payée n'est pas une réservation : le
  // dépôt ne la donne pas (décision 27). Reste à part l'argent arrivé trop
  // tard, le vélo ayant été repris : il est à rendre.
  const aRembourser = reservations.filter(paiementARembourser);
  const departsDuJour = actives.filter((r) => r.dateDebut <= jour && r.statut === "CONFIRMEE");
  const retoursDuJour = actives.filter((r) => r.dateFin <= jour && r.statut === "EN_COURS");

  // Le nom du vélo fait partie de la recherche : c'est ce que vise le lien
  // « Historique des sorties » depuis la fiche d'un vélo, qui sans cela ne
  // renvoyait jamais rien.
  const filtrees = reservations
    .filter((r) => {
      if (!recherche) return true;
      const terme = recherche.toLowerCase();
      return (
        r.reference.toLowerCase().includes(terme) ||
        `${r.client.prenom} ${r.client.nom}`.toLowerCase().includes(terme) ||
        r.client.email.toLowerCase().includes(terme) ||
        r.lignes.some((ligne) => ligne.veloNom.toLowerCase().includes(terme))
      );
    })
    .filter((r) => (filtreStatut ? r.statut === filtreStatut : true))
    .slice(0, 60);

  return (
    <div>
      <header>
        <p className="etiquette opacity-75">Exploitation</p>
        <h1 className="titre-editorial mt-3 text-[2rem]">Réservations</h1>
        <p className="mt-2 max-w-2xl text-[0.88rem] leading-relaxed text-gris-cadre">
          {actives.length} réservation{actives.length > 1 ? "s" : ""}, dont{" "}
          {actives.filter((r) => r.statut === "EN_COURS").length} en cours aujourd&apos;hui.
          {aRembourser.length > 0 && (
            <>
              {" "}
              <strong className="font-semibold text-orange-sourd">
                {aRembourser.length} paiement{aRembourser.length > 1 ? "s" : ""} reçu
                {aRembourser.length > 1 ? "s" : ""} trop tard
              </strong>
              , le vélo ayant été repris ou la demande annulée entre-temps&nbsp;: à rembourser au client.
            </>
          )}
        </p>
      </header>

      {/* La fiche d'une réservation, ouverte depuis la liste ou la sortie du jour. */}
      {detail && (
        <section
          aria-labelledby="titre-fiche"
          className="mt-8 rounded-[var(--radius-carte)] border-2 border-noir-piste/15 bg-white p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 id="titre-fiche" className="font-display text-[1rem] font-bold uppercase tracking-tight">
              Réservation <span className="font-mono">{detail}</span>
            </h2>
            {/* Fermer ramène à la réservation dans la liste : sa carte jusqu'à
                1280 px, sa ligne du tableau au-delà. */}
            <Link
              href={`${lienSansFiche}#resa-${fiche?.reference ?? detail}`}
              className="lien-souligne cible-elargie text-[0.82rem] font-semibold after:-inset-y-[13px] xl:hidden"
            >
              Fermer la fiche
            </Link>
            <Link
              href={`${lienSansFiche}#ligne-${fiche?.reference ?? detail}`}
              className="lien-souligne cible-elargie text-[0.82rem] font-semibold after:-inset-y-[13px] max-xl:hidden"
            >
              Fermer la fiche
            </Link>
          </div>
          {fiche ? (
            <FicheReservation reservation={fiche} regleRetard={regleRetard} />
          ) : (
            <p className="mt-3 text-[0.88rem] text-gris-cadre">Aucune réservation ne porte cette référence.</p>
          )}
        </section>
      )}

      {/* Départs et retours du jour */}
      <section className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="rounded-[var(--radius-carte)] bg-white p-6">
          <h2 className="font-display text-[1rem] font-bold uppercase tracking-tight">
            Vélos à remettre
          </h2>
          {departsDuJour.length === 0 ? (
            <p className="mt-4 text-[0.88rem] text-gris-cadre">
              Aucun vélo n&apos;attend d&apos;être remis.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {departsDuJour.map((reservation) => (
                <li key={reservation.id} className="flex items-baseline justify-between gap-4 text-[0.88rem]">
                  <span>
                    <strong className="font-semibold">
                      {reservation.client.prenom} {reservation.client.nom}
                    </strong>
                    <span className="block text-[0.78rem] text-gris-cadre">
                      <NomsVelos reservation={reservation} /> ·{" "}
                      {resumeOffre(reservation)}
                      {reservation.offre === "location-libre" &&
                        ` · CIP${reservation.cautionXof > 0 ? ` + caution ${formatXof(reservation.cautionXof)}` : ""} à réclamer`}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[0.78rem] text-gris-cadre">
                    {reservation.reference}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[var(--radius-carte)] bg-white p-6">
          <h2 className="font-display text-[1rem] font-bold uppercase tracking-tight">
            Vélos à récupérer
          </h2>
          {retoursDuJour.length === 0 ? (
            <p className="mt-4 text-[0.88rem] text-gris-cadre">Aucun vélo dehors dont le retour soit échu.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {retoursDuJour.map((reservation) => (
                <li key={reservation.id} className="flex items-baseline justify-between gap-4 text-[0.88rem]">
                  <span>
                    <strong className="font-semibold">
                      {reservation.client.prenom} {reservation.client.nom}
                    </strong>
                    <span className="block text-[0.78rem] text-gris-cadre">
                      <NomsVelos reservation={reservation} />
                      {reservation.offre === "location-libre" &&
                        ` · ${reservation.cautionXof > 0 ? `caution ${formatXof(reservation.cautionXof)} et ` : ""}CIP à rendre`}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[0.78rem] text-gris-cadre">
                    {reservation.reference}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mt-8">
        <CalendrierParc velos={velos} reservations={reservations} />
      </section>

      {/* Liste filtrable. Le filtre ramène ici, sous la barre collante du
          téléphone : sans l'ancre, la page se rechargeait tout en haut, et
          l'agent croyait que le filtre n'avait rien fait. Il passe par le
          routeur (next/form), sans recharger la page : rechargée, elle
          s'affichait parfois après que le navigateur avait renoncé à
          l'ancre, et restait en haut. */}
      <section id="liste" className="mt-8 scroll-mt-20 rounded-[var(--radius-carte)] bg-white p-6 lg:scroll-mt-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-display text-[1rem] font-bold uppercase tracking-tight">
            Toutes les réservations
          </h2>

          {/* La clé recrée les champs quand le filtre change. La page n'étant
              plus rechargée, ils garderaient sinon l'ancienne saisie après
              un retour en arrière ou un passage par le menu. */}
          <Form
            key={`${filtreStatut} ${recherche}`}
            action="/admin/reservations#liste"
            prefetch={false}
            className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
          >
            <input
              type="search"
              name="reference"
              defaultValue={recherche}
              placeholder="Référence, nom, email ou vélo"
              aria-label="Rechercher une réservation"
              className="h-11 w-full rounded-full border border-noir-piste/20 px-4 text-[0.85rem] sm:w-64 pointer-fine:h-9"
            />
            <select
              name="statut"
              defaultValue={filtreStatut}
              aria-label="Filtrer par statut"
              className="h-11 rounded-full border border-noir-piste/20 px-4 text-[0.85rem] pointer-fine:h-9"
            >
              <option value="">Tous les statuts</option>
              {Object.entries(libelles).map(([valeur, libelle]) => (
                <option key={valeur} value={valeur}>
                  {libelle}
                </option>
              ))}
            </select>
            <BoutonFiltrer />
          </Form>
        </div>

        {/* Une fiche par réservation, deux par ligne sur tablette : le
            tableau fait 860 px de large, et le statut comme le montant
            tombaient hors de l'écran, au bout d'une ligne qu'il fallait
            faire glisser. Avec la barre latérale, ouverte dès lg, il ne
            tient qu'à partir de xl. */}
        <ul className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:hidden">
          {filtrees.map((reservation) => (
            <li
              key={reservation.id}
              id={`resa-${reservation.reference}`}
              className="min-w-0 scroll-mt-20 rounded-[var(--radius-carte)] border border-noir-piste/12 bg-white p-4 lg:scroll-mt-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {reservation.client.prenom} {reservation.client.nom}
                  </p>
                  <p className="font-mono text-[0.76rem] text-gris-cadre">{reservation.reference}</p>
                </div>
                <Pastille ton={etiquette(reservation).ton}>{etiquette(reservation).texte}</Pastille>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[0.84rem]">
                <div>
                  <dt className="text-[0.75rem] text-gris-cadre">Date</dt>
                  <dd>
                    {formatDate(reservation.dateDebut)}
                    <span className="block text-[0.76rem] text-gris-cadre tabular-nums">
                      {formatPlageReservation(reservation)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.75rem] text-gris-cadre">Total</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatXof(reservation.totalXof)}
                    <ReglementEspeces reservation={reservation} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.75rem] text-gris-cadre">Vélo</dt>
                  <dd>
                    <NomsVelos reservation={reservation} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.75rem] text-gris-cadre">Formule</dt>
                  <dd>
                    {resumeOffre(reservation)}
                    {reservation.cautionXof > 0 && (
                      <span className="block text-[0.76rem] text-gris-cadre">
                        caution {formatXof(reservation.cautionXof)} en espèces
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-[0.76rem] text-gris-cadre [overflow-wrap:anywhere]">{reservation.client.email}</p>
              <Link
                href={lienFiche(reservation.reference)}
                className="lien-souligne cible-elargie mt-2 inline-block text-[0.8rem] font-semibold text-orange-sourd after:-inset-y-[13px]"
              >
                Ouvrir la fiche
              </Link>
            </li>
          ))}
          {filtrees.length === 0 && (
            <li className="py-8 text-center text-[0.9rem] text-gris-cadre md:col-span-2">
              Aucune réservation ne correspond à cette recherche.
            </li>
          )}
        </ul>

        <div className="mt-6 hidden overflow-x-auto xl:block">
          <table className="w-full min-w-[54rem] border-collapse text-left text-[0.85rem]">
            <caption className="sr-only">Liste des réservations</caption>
            <thead>
              <tr className="border-b border-noir-piste/15 text-xs uppercase tracking-[0.1em] text-gris-cadre">
                <th scope="col" className="py-3 pr-4 font-semibold">Référence</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Client</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Vélo</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Formule</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Date</th>
                <th scope="col" className="py-3 pr-4 text-right font-semibold">Total</th>
                <th scope="col" className="py-3 font-semibold">Statut</th>
              </tr>
            </thead>
            <tbody>
              {filtrees.map((reservation) => (
                <tr key={reservation.id} id={`ligne-${reservation.reference}`} className="scroll-mt-4 border-b border-noir-piste/8">
                  <td className="py-3 pr-4 font-mono text-[0.78rem]">
                    <Link href={lienFiche(reservation.reference)} className="lien-souligne" title="Ouvrir la fiche">
                      {reservation.reference}
                    </Link>
                  </td>
                  <td className="py-3 pr-4">
                    {reservation.client.prenom} {reservation.client.nom}
                    <span className="block text-[0.76rem] text-gris-cadre">
                      {reservation.client.email}
                    </span>
                  </td>
                  <td className="py-3 pr-4">
                    <NomsVelos reservation={reservation} />
                  </td>
                  <td className="py-3 pr-4">
                    {resumeOffre(reservation)}
                    {reservation.cautionXof > 0 && (
                      <span className="block text-[0.76rem] text-gris-cadre">
                        caution {formatXof(reservation.cautionXof)} en espèces
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {formatDate(reservation.dateDebut)}
                    {/* L'horaire compte autant que le jour depuis qu'un
                        même vélo sort plusieurs fois dans la journée. */}
                    <span className="block text-[0.76rem] text-gris-cadre tabular-nums">
                      {formatPlageReservation(reservation)}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {formatXof(reservation.totalXof)}
                    <ReglementEspeces reservation={reservation} />
                  </td>
                  <td className="py-3">
                    <Pastille ton={etiquette(reservation).ton}>{etiquette(reservation).texte}</Pastille>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filtrees.length === 0 && (
            <p className="py-10 text-center text-[0.9rem] text-gris-cadre">
              Aucune réservation ne correspond à cette recherche.
            </p>
          )}
        </div>

        {reservations.length > filtrees.length && (
          <p className="mt-4 text-[0.8rem] text-gris-cadre">
            {filtrees.length} lignes affichées sur {reservations.length}.
            Affinez la recherche ou exportez en CSV depuis le tableau de bord pour la liste
            complète.
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * Le statut affiché. Un paiement reçu hors délai passe avant tout : la
 * réservation est restée « à payer », mais l'argent est arrivé, et il est
 * à rendre.
 */
function etiquette(reservation: Reservation): { texte: string; ton: (typeof tons)[StatutReservation] } {
  return paiementARembourser(reservation)
    ? { texte: "À rembourser", ton: "alerte" }
    : { texte: libelles[reservation.statut], ton: tons[reservation.statut] };
}

/**
 * Les vélos de la réservation, chaque nom d'un seul tenant : « Prestige
 * N° 1 » ne se coupe plus entre « N° » et « 1 ».
 */
function NomsVelos({ reservation }: { reservation: Reservation }) {
  return (
    <>
      {reservation.lignes.map((ligne, index) => (
        <Fragment key={ligne.veloId}>
          {index > 0 && ", "}
          <span className="whitespace-nowrap">{ligne.veloNom}</span>
        </Fragment>
      ))}
    </>
  );
}

/**
 * La fiche d'une réservation : le client à appeler, la sortie, les vélos,
 * l'argent, ce que le calcul d'une offre de groupe a donné, et pour une
 * offre de groupe payée, les minutes de retard au retour.
 */
function FicheReservation({
  reservation,
  regleRetard,
}: {
  reservation: Reservation;
  regleRetard: { toleranceMinutes: number; penaliteParMinuteXof: number } | null;
}) {
  const telephone = reservation.client.telephone;
  const details = reservation.offreDetails;
  const groupe = estOffreGroupe(reservation.offre);
  const payee = reservation.statut === "CONFIRMEE" || reservation.statut === "EN_COURS" || reservation.statut === "TERMINEE";
  return (
    <div className={`mt-4 grid grid-cols-1 gap-5 ${groupe ? "lg:grid-cols-2" : ""}`}>
      <dl className={`grid grid-cols-1 gap-x-6 gap-y-3 text-[0.86rem] sm:grid-cols-2 ${groupe ? "" : "lg:grid-cols-3"}`}>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Client</dt>
          <dd className="font-semibold">
            {reservation.client.prenom} {reservation.client.nom}
            <span className="block text-[0.78rem] font-normal text-gris-cadre [overflow-wrap:anywhere]">{reservation.client.email}</span>
            {telephone && (
              <a href={`tel:${telephone.replace(/\s/g, "")}`} className="lien-souligne cible-elargie block w-fit whitespace-nowrap text-[0.82rem] font-semibold">
                {telephone}
              </a>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Statut</dt>
          <dd className="mt-0.5">
            <Pastille ton={etiquette(reservation).ton}>{etiquette(reservation).texte}</Pastille>
          </dd>
        </div>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Formule</dt>
          <dd>{resumeOffre(reservation)}</dd>
        </div>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Date</dt>
          <dd>
            {formatDate(reservation.dateDebut)}
            <span className="block text-[0.78rem] text-gris-cadre tabular-nums">{formatPlageReservation(reservation)}</span>
          </dd>
        </div>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Vélos</dt>
          <dd>
            <NomsVelos reservation={reservation} />
          </dd>
        </div>
        <div>
          <dt className="text-[0.75rem] text-gris-cadre">Total</dt>
          <dd className="font-semibold tabular-nums">
            {formatXof(reservation.totalXof)}
            <ReglementEspeces reservation={reservation} />
          </dd>
        </div>
        {reservation.message && (
          <div className="col-span-full">
            <dt className="text-[0.75rem] text-gris-cadre">Message du client</dt>
            <dd className="leading-relaxed [overflow-wrap:anywhere]">{reservation.message}</dd>
          </div>
        )}
      </dl>

      {groupe && (
      <div className="grid gap-4">
        {details && (
          <div className="rounded-[var(--radius-bouton)] bg-craie px-4 py-3 text-[0.84rem] leading-relaxed">
            <p className="font-semibold">Ce que le calcul a donné à la réservation</p>
            <ul className="mt-1 space-y-0.5">
              {details.mode && <li>{details.mode === "budget" ? "Le groupe a donné son budget" : "Le groupe a donné sa durée"}{typeof details.budgetXof === "number" ? ` : ${formatXof(details.budgetXof)}` : ""}.</li>}
              {typeof details.cocos === "number" && details.cocos > 0 && <li>Cocos : {details.cocos}{details.coco === "petit" ? ", petit format" : details.coco === "grand" ? ", grand format" : ""}.</li>}
              {typeof details.gateaux === "number" && details.gateaux > 0 && <li>Gâteaux : {details.gateaux}.</li>}
              {typeof details.eaux === "number" && details.eaux > 0 && <li>Bouteilles d&apos;eau : {details.eaux}.</li>}
              {details.accompagnateur === true && <li>Avec accompagnateur{typeof details.accompagnateurXof === "number" ? ` (${formatXof(details.accompagnateurXof)})` : ""}.</li>}
              {/* Gbashi Bike : les vélos à sortir, gamme par gamme. */}
              {velosParGamme(details.gammes) && <li>Vélos par gamme : {velosParGamme(details.gammes)}.</li>}
              {typeof details.reductionXof === "number" && details.reductionXof > 0 && <li>Réduction (abonné à nos réseaux) : {formatXof(details.reductionXof)}.</li>}
              {typeof details.fraisPaiementXof === "number" && details.fraisPaiementXof > 0 && <li>Frais de paiement électronique : {formatXof(details.fraisPaiementXof)}.</li>}
              {typeof details.prixBarreXof === "number" && <li>Prix barré affiché : {formatXof(details.prixBarreXof)}.</li>}
            </ul>
            {typeof details.recapitulatif === "string" && details.recapitulatif.trim() && (
              <details className="mt-2">
                <summary className="cursor-pointer font-semibold">Le récapitulatif envoyé au client</summary>
                <p className="mt-1 whitespace-pre-line">{details.recapitulatif}</p>
              </details>
            )}
          </div>
        )}
        {/* La clé : d'une fiche à l'autre, sans rechargement, les minutes et
            la pénalité de la précédente restaient affichées. */}
        {payee ? (
          <SaisieRetard
            key={reservation.reference}
            reference={reservation.reference}
            retard={reservation.retard}
            regle={regleRetard}
          />
        ) : (
          <p className="text-[0.82rem] text-gris-cadre">
            Les minutes de retard se notent une fois la réservation payée.
          </p>
        )}
      </div>
      )}
    </div>
  );
}

/**
 * « 2 Classique, 2 Premium, 1 Prestige » : les vélos d'une réservation
 * Gbashi Bike par gamme, tels que le calcul les a notés. Vide quand il n'en
 * dit rien.
 */
function velosParGamme(gammes: unknown): string {
  if (!gammes || typeof gammes !== "object") return "";
  const parGamme = gammes as Record<string, unknown>;
  return GAMMES.flatMap((gamme) => {
    const nombre = parGamme[gamme.code];
    return typeof nombre === "number" && Number.isInteger(nombre) && nombre > 0 ? [`${nombre} ${gamme.nom}`] : [];
  }).join(", ");
}

/** « Espèces, encaissé par Koffi » sous le montant d'une vente au comptoir. */
function ReglementEspeces({ reservation }: { reservation: Reservation }) {
  if (!estVenteEspeces(reservation)) return null;
  const par = paiementPrincipal(reservation)?.encaissePar;
  return (
    <span className="block text-[0.76rem] font-normal text-gris-cadre">
      Espèces{par ? `, encaissé par ${par}` : ""}
    </span>
  );
}
