import Link from "next/link";

import { Section, TitreSection } from "@/components/ui";
import {
  COCOS_ROAD_TRIP,
  DUREES_LOCATION_LIBRE,
  GAMME_LA_PLUS_PRISE,
  GAMMES,
  GRILLE_HORAIRE,
  prixEntreeLocation,
  sortieEncadreeDe,
  SUITE_LOCATION_LIBRE_FERMEE,
  TITRE_LOCATION_LIBRE_FERMEE,
  velosEnEtatDe,
  type GammeVelo,
} from "@/data/offres";
import { formatNombre, formatXof } from "@/lib/format";
import type { Velo } from "@/lib/types";

/**
 * Les trois gammes, côte à côte.
 *
 * Le client doit comprendre **pourquoi** un vélo coûte deux fois plus
 * qu'un autre. Afficher trois prix sans rien d'autre ne l'explique pas :
 * chaque colonne dit donc ce qui change dans la machine, suspension et
 * freinage, parce que c'est exactement ce qui justifie l'écart.
 *
 * Le tableau des durées est lu de haut en bas : un client compare les
 * trois prix d'une même durée d'un coup d'œil, ce qu'une liste par
 * gamme ne permet pas.
 *
 * Les chiffres viennent tous de `src/data/offres.ts`. Aucun n'est
 * recopié ici : changer un tarif à un seul endroit change la page.
 */

/**
 * Ce qui distingue chaque gamme vient de `GAMMES` (src/data/offres.ts).
 * `machine` décrit ce qu'on trouve dans la gamme, et non une règle
 * technique uniforme : la Classique va du VTT dame à sept vitesses au
 * tout-suspendu à freins à disque. Prétendre le contraire ferait mentir
 * la fiche de la moitié des vélos. Le nombre de vélos se compte sur le parc.
 */
function auChoix(nombre: number): string {
  if (nombre === 0) return "Aucun pour le moment";
  return nombre === 1 ? "Un seul exemplaire" : `${nombre} vélos`;
}

export function LesGammes({
  velos,
  offresGroupe = false,
  locationLibre = true,
  grille = GRILLE_HORAIRE,
  cautionXof,
}: {
  velos: Velo[];
  offresGroupe?: boolean;
  /**
   * La location libre se réserve-t-elle en ligne ? Fermée depuis le tableau
   * de bord : ni prix à l'heure ni grille, et une gamme sans road trip ne
   * mène plus à sa réservation.
   */
  locationLibre?: boolean;
  /** La grille réglée dans l'administration (Réglages des produits). */
  grille?: Record<GammeVelo, readonly { heures: number; prixXof: number }[]>;
  /** La caution réglée de la location libre : aucune quand elle vaut 0. */
  cautionXof: number;
}) {
  // Les durées qu'au moins une gamme propose, dans l'ordre.
  const durees = DUREES_LOCATION_LIBRE.filter((heures) =>
    GAMMES.some((gamme) => grille[gamme.code].some((palier) => palier.heures === heures)),
  );
  // La plus longue durée revient-elle, dans chaque gamme, le moins cher à
  // l'heure ? Une seule durée n'a rien à quoi se comparer.
  const forfaitLePlusAvantageux = durees.length > 1 && GAMMES.every((gamme) => {
    const paliers = grille[gamme.code];
    const dernier = paliers[paliers.length - 1];
    return (
      dernier !== undefined &&
      dernier.heures === durees[durees.length - 1] &&
      paliers.every((palier) => dernier.prixXof / dernier.heures <= palier.prixXof / palier.heures)
    );
  });

  return (
    <Section fond="craie" className="py-20 sm:py-28">
      {/* Fermée en ligne, la location libre n'affiche plus ses tarifs : le
          titre et l'introduction parlent alors des machines. */}
      <TitreSection className="max-w-2xl">{locationLibre ? "Trois gammes, trois tarifs" : "Trois gammes de vélos"}</TitreSection>
      <p className="mt-4 max-w-2xl text-[1rem] leading-relaxed text-gris-cadre">
        {locationLibre
          ? "Le prix dépend du vélo, pas de la durée seule. Plus la machine encaisse la piste, plus elle coûte, et vous voyez exactement ce que vous payez en plus."
          : "Ce qui change d'une gamme à l'autre, c'est la machine : plus elle encaisse la piste, plus la route des Pêches se roule en douceur."}
      </p>
      {!locationLibre && (
        <div className="mt-6 max-w-2xl rounded-[var(--radius-carte)] border border-noir-piste/15 bg-white px-5 py-4">
          <p className="text-[0.95rem] font-semibold">{TITRE_LOCATION_LIBRE_FERMEE}</p>
          <p className="mt-1 text-[0.9rem] leading-relaxed text-gris-cadre">{SUITE_LOCATION_LIBRE_FERMEE}</p>
          <Link href="/produits" className="lien-souligne cible-elargie mt-2 inline-block text-[0.88rem] font-semibold text-orange-sourd after:-inset-y-[13px]">
            Voir nos sorties
          </Link>
        </div>
      )}

      {/* Trois colonnes dès 900 px seulement : plus tôt, les cartes tombent à
          220 px et le badge « Le plus pris » sort du cadre. En dessous, une
          carte par ligne, sa liste bridée pour garder chaque valeur près de
          son intitulé. */}
      <div className="mt-12 grid gap-5 min-[900px]:grid-cols-3">
        {GAMMES.map((gamme) => {
          const disponibles = velos.filter(
            (velo) => velo.gamme === gamme.code && velo.statut !== "RETIRE",
          );
          // La gamme que les clients prennent le plus : le Premium.
          const misEnAvant = gamme.code === GAMME_LA_PLUS_PRISE;
          // Le road trip du samedi, pour le Premium et le Prestige. Le
          // Classique n'a pas de sortie encadrée en ligne (Gbashi bike se
          // commande sur WhatsApp) : ni ligne de sortie, ni cocos offertes.
          // Offres de groupe ouvertes (décision 1) : plus de road trip par gamme.
          const sortie = offresGroupe ? null : sortieEncadreeDe(gamme.code, velosEnEtatDe(gamme.code, velos));

          return (
            <article
              key={gamme.code}
              className={`flex flex-col rounded-[var(--radius-bloc)] border p-7 min-[900px]:p-5 lg:p-7 ${
                misEnAvant
                  ? "border-orange-signal bg-white shadow-[0_2px_24px_rgba(28,27,25,0.08)]"
                  : "border-noir-piste/15 bg-white"
              }`}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="titre-editorial text-[1.5rem]">{gamme.nom}</h3>
                {misEnAvant && (
                  <span className="shrink-0 rounded-full bg-orange-signal px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] text-noir-piste">
                    Le plus pris
                  </span>
                )}
              </div>

              <p className="mt-3 text-[0.9rem] leading-relaxed text-gris-cadre">
                {gamme.pourQui}
              </p>

              {/* Le prix d'entrée, en gros : c'est le premier chiffre que
                  le client cherche, et celui qu'il retient. Rien quand la
                  location libre est fermée en ligne. */}
              {locationLibre && (
                <>
                  <p className="mt-6 font-display text-[2.4rem] font-extrabold leading-none tabular-nums text-orange-sourd min-[900px]:text-[2rem] lg:text-[2.4rem]">
                    {formatXof(prixEntreeLocation(gamme.code, grille))}
                  </p>
                  <p className="mt-1 text-[0.82rem] text-gris-cadre">l&apos;heure, frais compris</p>
                </>
              )}

              <dl className="mt-6 max-w-md space-y-2.5 border-t border-noir-piste/12 pt-5 text-[0.86rem]">
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-gris-cadre">La machine</dt>
                  <dd className="text-right font-medium">{gamme.machine}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-gris-cadre">Dans la gamme</dt>
                  <dd className="text-right font-medium">{auChoix(disponibles.length)}</dd>
                </div>
                {sortie && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-gris-cadre">{sortie.nom}</dt>
                    <dd className="text-right font-medium tabular-nums">
                      {sortie.avantPrix} {formatXof(sortie.prixMinimum)} / pers.
                    </dd>
                  </div>
                )}
                {sortie && sortie.groupeMin > 1 && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-gris-cadre">En groupe</dt>
                    <dd className="text-right font-medium">{sortie.groupeMin} personnes min.</dd>
                  </div>
                )}
                {sortie && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-gris-cadre">Offert au retour</dt>
                    <dd className="text-right font-medium">
                      Eau + {COCOS_ROAD_TRIP} cocos
                    </dd>
                  </div>
                )}
              </dl>

              <p className="mt-5 text-[0.82rem] text-gris-cadre">
                {disponibles.length > 0
                  ? `${disponibles.length} vélo${disponibles.length > 1 ? "s" : ""} : ${disponibles
                      .map((velo) => velo.nom)
                      .join(", ")}`
                  : "Aucun vélo dans cette gamme pour le moment."}
              </p>

              {/* La réservation de la gamme : la location libre, ou son road
                  trip quand la location libre est fermée en ligne. */}
              {(locationLibre || sortie) && (
                <Link
                  href={`/reserver/${gamme.code.toLowerCase()}`}
                  className={`mt-6 inline-flex justify-center rounded-[var(--radius-bouton)] px-5 py-3 text-center text-[0.88rem] font-semibold transition-opacity hover:opacity-85 ${
                    misEnAvant
                      ? "bg-orange-signal text-noir-piste"
                      : "border border-noir-piste/25 text-noir-piste"
                  }`}
                >
                  Réserver un vélo {gamme.nom}
                </Link>
              )}
              {/* Rien à réserver dans la gamme : la carte mène aux sorties. */}
              {!locationLibre && !sortie && (
                <Link
                  href="/produits"
                  className="mt-6 inline-flex justify-center rounded-[var(--radius-bouton)] border border-noir-piste/25 px-5 py-3 text-center text-[0.88rem] font-semibold text-noir-piste transition-opacity hover:opacity-85"
                >
                  Voir nos sorties
                </Link>
              )}
            </article>
          );
        })}
      </div>

      {/* La grille de la location libre, tant qu'elle se réserve en ligne. */}
      {locationLibre && (
      <>
      {/* La comparaison ligne à ligne : c'est elle qui rend l'écart
          lisible, là où trois colonnes séparées obligent à faire le
          calcul de tête. La phrase sur les frais passe au-dessus, en
          largeur de lecture : dans la légende, elle courait sur toute la
          largeur du tableau. */}
      <p className="mt-10 max-w-2xl text-[0.86rem] leading-relaxed text-gris-cadre">
        Tous les tarifs sont frais compris&nbsp;: le montant affiché est celui que vous payez.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-left text-[0.84rem] sm:min-w-[34rem] sm:text-[0.9rem]">
          <caption className="pb-3 text-left text-[0.86rem] text-gris-cadre">
            Location libre&nbsp;: ce que coûte chaque durée, par gamme, en FCFA.
          </caption>
          <thead>
            <tr className="border-b border-noir-piste/20 text-xs uppercase tracking-[0.06em] text-gris-cadre">
              <th className="py-2.5 pr-2 font-semibold sm:pr-4">Gamme</th>
              {durees.map((heures) => (
                <th key={heures} className="py-2.5 pr-2 text-right font-semibold sm:pr-4">
                  {heures}&nbsp;h
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GAMMES.map((gamme) => (
              <tr key={gamme.code} className="border-b border-noir-piste/10">
                <td className="py-3 pr-2 font-semibold sm:pr-4">{gamme.nom}</td>
                {durees.map((heures) => {
                  const prix = grille[gamme.code].find((palier) => palier.heures === heures)?.prixXof;
                  return (
                    <td key={heures} className="py-3 pr-2 text-right tabular-nums sm:pr-4">
                      {/* L'unité est dite une fois dans la légende sur
                          téléphone : répétée dans chaque case, elle faisait
                          déborder le tableau et cachait les 3 h et 4 h. */}
                      {prix === undefined ? (
                        <>
                          <span aria-hidden="true" className="text-gris-cadre">
                            -
                          </span>
                          <span className="sr-only">non proposé</span>
                        </>
                      ) : (
                        <>
                          <span className="sm:hidden">{formatNombre(prix)}</span>
                          <span className="hidden sm:inline">{formatXof(prix)}</span>
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-5 max-w-2xl text-[0.84rem] leading-relaxed text-gris-cadre">
        {/* Dit seulement quand la grille réglée le rend vrai pour chaque gamme. */}
        {forfaitLePlusAvantageux && `Le forfait de ${durees[durees.length - 1]} heures est le plus avantageux de chaque ligne. `}
        {cautionXof > 0
          ? "La location libre demande une caution, rendue à la restitution du vélo ; le road trip n'en demande aucune, la sortie étant encadrée."
          : "Aucune caution à laisser, ni pour la location libre ni pour le road trip."}
      </p>
      </>
      )}
    </Section>
  );
}
