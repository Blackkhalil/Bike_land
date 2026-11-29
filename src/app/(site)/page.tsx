import type { Metadata } from "next";

import { Assistance } from "@/components/accueil/Assistance";
import { Avis } from "@/components/accueil/Avis";
import { CarrouselPhotos } from "@/components/accueil/CarrouselPhotos";
import { LesGammes } from "@/components/accueil/LesGammes";
import { CatalogueApercu } from "@/components/accueil/CatalogueApercu";
import { CommentCaMarche } from "@/components/accueil/CommentCaMarche";
import { Hero } from "@/components/accueil/Hero";
import { ItinerairesApercu } from "@/components/accueil/ItinerairesApercu";
import { VeloEnVedette } from "@/components/accueil/VeloEnVedette";
import { DonneesStructurees } from "@/components/DonneesStructurees";
import { GRILLE_HORAIRE, locationLibreEnLigne } from "@/data/offres";
import { depot } from "@/lib/db";
import { accueil } from "@/lib/donnees-structurees";
import { formatXof } from "@/lib/format";
import { offresGroupeEnVente } from "@/lib/offres-groupe/vitrine";
import { lireOuverture } from "@/lib/ouverture";
import { photosDuCarrousel } from "@/lib/photos-carrousel";
import { metadonneesPage } from "@/lib/seo";
import { site } from "@/lib/site";

/** L'heure de vélo la moins chère, toutes gammes confondues. */
const PRIX_HEURE_MINIMUM = Math.min(...Object.values(GRILLE_HORAIRE).map((grille) => grille[0].prixXof));

// Le mot-clé d'abord (« location de vélos à Cotonou »), la marque ensuite.
export const metadata: Metadata = metadonneesPage({
  titre: `Location de vélos à Cotonou, route des Pêches · ${site.nom}`,
  titreAbsolu: true,
  description:
    `Louez un vélo à Cotonou dès ${formatXof(PRIX_HEURE_MINIMUM)} l'heure ou partez en road trip encadré ` +
    "le week-end sur la route des Pêches. Réservez en ligne, payez en Mobile Money.",
  chemin: "/",
});

/**
 * Page d'accueil.
 *
 * Six sections seulement, en alternance franche noir / craie / lagune :
 * le héros, la flotte avec ses tarifs, les tours, la séquence de
 * location, les avis, la clôture.
 *
 * Les sections de l'ancienne version qui empilaient les arguments
 * (« Ce que vous cherchiez », « Raisons », « Passion », le schéma
 * annoté, l'accordéon d'entretien, les deux tuiles aujourd'hui/demain)
 * sont retirées : elles répétaient le même propos sur six écrans. Leurs
 * fichiers ont été supprimés le 13 novembre 2026 ; l'historique Git les
 * garde.
 */
/**
 * Page rendue une fois puis servie telle quelle pendant cinq minutes.
 *
 * Rien ici n'a besoin d'être frais à la seconde : le parc change deux
 * fois par an, les avis quand on en publie un. Sans ce cache, chaque
 * visiteur déclenchait deux requêtes en base, et à soixante visiteurs
 * simultanés, le pool de connexions était épuisé et la page renvoyait
 * une erreur. C'est mesuré, pas supposé.
 *
 * La disponibilité des vélos, elle, n'est jamais servie depuis un cache :
 * elle se joue dans le tunnel et, en dernier ressort, dans la
 * transaction sérialisable qui écrit la réservation.
 */
export const revalidate = 300;

export default async function PageAccueil() {
  const [velos, photos, ouverture] = await Promise.all([
    depot.listerVelos(),
    photosDuCarrousel(),
    lireOuverture(),
  ]);
  // La location libre en ligne, fermée depuis le tableau de bord : les
  // boutons mènent aux sorties, et les prix à l'heure disparaissent.
  const locationLibre = locationLibreEnLigne(ouverture);
  return (
    <>
      <DonneesStructurees donnees={accueil()} />
      <Hero locationLibre={locationLibre} />
      <CatalogueApercu velos={velos.slice(0, 4)} />
      {/* Les trois gammes juste après l'aperçu du parc : le visiteur
          vient de voir des vélos, c'est le moment où il se demande
          pourquoi ils n'ont pas tous le même prix. */}
      <LesGammes
        velos={velos}
        offresGroupe={Boolean(await offresGroupeEnVente(ouverture))}
        locationLibre={locationLibre}
      />
      <ItinerairesApercu />
      <CommentCaMarche />
      <VeloEnVedette locationLibre={locationLibre} />
      <Avis />
      {/* Les photos, en bas : on laisse la page dire d'abord ce qu'on
          fait, avant de montrer l'ambiance. Le dossier public/carrousel
          les fournit, rien à tenir à jour ici. */}
      <CarrouselPhotos photos={photos} />
      <Assistance />
    </>
  );
}
