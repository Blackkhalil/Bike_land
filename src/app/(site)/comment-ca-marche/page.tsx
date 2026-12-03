import type { Metadata } from "next";

import { BoutonLien } from "@/components/Bouton";
import { VeloIllustration } from "@/components/VeloIllustration";
import { Section, TitreSection } from "@/components/ui";
import { etapesLocation } from "@/data/contenus";
import { locationLibreEnLigne } from "@/data/offres";
import { lireOuverture } from "@/lib/ouverture";
import { moyensDisponibles } from "@/lib/paiement";
import { DonneesStructurees } from "@/components/DonneesStructurees";
import { filDAriane } from "@/lib/donnees-structurees";
import { metadonneesPage } from "@/lib/seo";

/** Location libre fermée en ligne : on n'y loue plus, on y réserve une sortie. */
export async function generateMetadata(): Promise<Metadata> {
  const locationLibre = locationLibreEnLigne(await lireOuverture());
  return metadonneesPage({
    titre: locationLibre ? "Louer un vélo à Cotonou en cinq étapes" : "Réserver chez Bike Land en cinq étapes",
    description:
      (locationLibre ? "Choisissez votre gamme" : "Choisissez votre sortie") +
      ", réservez en ligne sans créer de compte, payez en Mobile Money et retrouvez " +
      "le coordinateur au départ, à Cotonou.",
    chemin: "/comment-ca-marche",
  });
}

/**
 * Régénérée au plus toutes les cinq minutes, et après chaque geste du tableau
 * de bord : l'étape 02 et le bouton du bas ne proposent la location libre que
 * si elle est ouverte en ligne.
 */
export const revalidate = 300;

export default async function PageCommentCaMarche() {
  const locationLibre = locationLibreEnLigne(await lireOuverture());
  return (
    <>
      <DonneesStructurees donnees={filDAriane([{ nom: "Comment ça marche", chemin: "/comment-ca-marche" }])} />
      <Section fond="noir" className="pb-16 pt-32 sm:pt-40">
        <TitreSection as="h1" taille="lg" className=" max-w-4xl">
          De l&apos;envie
          <br />
          au départ, <span className="whitespace-nowrap">en cinq étapes</span>
        </TitreSection>
        <p className="mt-6 max-w-2xl text-[1.02rem] leading-relaxed text-craie/70">
          Nous avons retiré tout ce qui pouvait l&apos;être&nbsp;: pas de compte à créer, pas de
          dossier à constituer, pas de photocopie de passeport. Il reste le vélo et la route.
        </p>
      </Section>

      <Section fond="craie" className="py-20">
        <ol className="border-t border-noir-piste/12">
          {etapesLocation(locationLibre).map((etape) => (
            <li
              key={etape.numero}
              className="grid gap-4 border-b border-noir-piste/12 py-9 sm:grid-cols-12 sm:gap-8"
            >
              <p className="font-display text-[2.2rem] font-extrabold leading-none tabular-nums text-orange-sourd sm:col-span-2">
                {etape.numero}
              </p>
              <h2 className="font-display text-[1.25rem] font-bold uppercase leading-tight tracking-[-0.01em] sm:col-span-4">
                {etape.titre}
              </h2>
              <p className="text-[0.98rem] leading-relaxed text-gris-cadre sm:col-span-6">
                {etape.detail}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      <Section fond="craie" className="pb-20">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div>
            <TitreSection>
              Mobile Money
              <br />
              d&apos;abord
            </TitreSection>
            <p className="mt-6 max-w-md text-[0.98rem] leading-relaxed text-gris-cadre">
              Au Bénin, le Mobile Money est le moyen de paiement du quotidien. C&apos;est donc le
              seul que nous acceptons en ligne&nbsp;: MTN MoMo, Moov Money ou Celtiis Cash, depuis votre
              téléphone, sans carte ni compte à créer. Au comptoir, les espèces sont aussi acceptées.
            </p>
            <ul className="mt-8 space-y-0">
              {moyensDisponibles.map((moyen) => (
                <li
                  key={moyen.code}
                  className="flex items-baseline justify-between gap-4 border-b border-noir-piste/12 py-4 first:border-t"
                >
                  <span className="whitespace-nowrap font-semibold">{moyen.libelle}</span>
                  <span className="text-right text-[0.85rem] text-gris-cadre">{moyen.detail}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-[0.88rem] leading-relaxed text-gris-cadre">
              Les transactions passent par un agrégateur béninois agréé. Bike Land ne voit ni ne
              conserve vos coordonnées bancaires.
            </p>
          </div>

          {/* Sous 1024 px, l'illustration reste à sa taille : en pleine
              largeur, elle faisait 704 × 427 px sur tablette. */}
          <div
            className="mx-auto grid w-full max-w-sm place-items-center overflow-hidden rounded-[var(--radius-bloc)] px-8 py-10 lg:max-w-none lg:py-16"
            style={{ background: "#e0dcd3" }}
          >
            <VeloIllustration
              categorie="RANDONNEUR"
              teintes={["#c44a04", "#f2efe9"]}
              className="w-full max-w-lg"
            />
          </div>
        </div>
      </Section>

      {/* Trois colonnes dès 768 px : les trois listes courtes s'empilaient
          sur toute la largeur de la tablette. */}
      <Section fond="craie" className="pb-20">
        <div className="grid gap-12 md:grid-cols-3 md:gap-8 lg:gap-12">
          {[
            {
              titre: "Ce qui est compris",
              points: [
                "Un coordinateur qui encadre toute la sortie",
                "Le vélo réglé à votre taille",
                "Casque, antivol, kit de réparation et pompe",
                "Éclairage avant et arrière",
                "Une eau de coco au départ",
                "Un point technique complet avant de rouler",
              ],
            },
            {
              titre: "Ce qui est en option",
              points: [
                "Sacoches supplémentaires",
                "Compteur GPS avec nos traces",
              ],
            },
            {
              titre: "Ce qui reste à votre charge",
              points: [
                "Les hébergements et les repas",
                "Le transport jusqu'au point de départ",
                "Les réparations dues à une négligence",
                "Le rapatriement au-delà de 60\u00a0km",
              ],
            },
          ].map((bloc) => (
            <div key={bloc.titre}>
              <h2 className="font-display text-[1.15rem] font-bold uppercase tracking-tight md:max-[800px]:min-h-[2lh]">
                {bloc.titre}
              </h2>
              <ul className="mt-5">
                {bloc.points.map((point) => (
                  <li
                    key={point}
                    className="border-b border-noir-piste/12 py-3 text-[0.92rem] leading-relaxed text-gris-cadre first:border-t"
                  >
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-16 flex flex-wrap gap-3">
          <BoutonLien href={locationLibre ? "/velos" : "/produits"} variante="primaire" taille="lg">
            {locationLibre ? "Choisir ma gamme" : "Voir nos sorties"}
          </BoutonLien>
          <BoutonLien href="/contact" variante="contour" taille="lg" className="text-noir-piste">
            Poser une question
          </BoutonLien>
        </div>
      </Section>
    </>
  );
}
