import { BoutonLien } from "@/components/Bouton";
import { VeloTilt } from "@/components/accueil/VeloTilt";
import { GAMMES, GRILLE_HORAIRE, prixEntreeLocation, prixMinimumLocation, type GammeVelo } from "@/data/offres";
import { formatNombre } from "@/lib/format";

/**
 * Le vélo en pleine page, façon fiche produit.
 *
 * Composition en trois plans, du fond vers l'avant :
 *
 *  1. un fond noir semé de points et de grands cercles sourds, qui
 *     donne de la matière sans rien dire ;
 *  2. une **bande orange verticale**, décalée à droite, qui coupe la
 *     page et sert de fond au sujet ;
 *  3. le **vélo**, posé à cheval sur les deux, c'est ce chevauchement
 *     qui crée la profondeur, bien plus qu'une ombre portée.
 *
 * Le vélo est une photo sur fond **noir pur**, affichée en fusion
 * `screen` : le noir y devient transparent quel que soit ce qu'il y a
 * derrière. La machine se pose donc sur l'orange comme sur le noir, sans
 * détourage ni PNG à canal alpha. C'est ce qui rend le chevauchement
 * possible avec le matériel dont on dispose.
 */
export function VeloEnVedette({
  locationLibre = true,
  grille = GRILLE_HORAIRE,
}: {
  locationLibre?: boolean;
  /** La grille réglée dans l'administration (Réglages des produits). */
  grille?: Record<GammeVelo, readonly { heures: number; prixXof: number }[]>;
}) {
  // L'heure la moins chère et la plus chère du parc, lues dans la grille
  // réglée : la fourchette suit chaque changement de tarif.
  const prixMinimum = prixMinimumLocation(grille);
  const prixMaximum = Math.max(...GAMMES.map((gamme) => prixEntreeLocation(gamme.code, grille)));

  return (
    <section className="relative isolate overflow-hidden bg-noir-piste text-craie">
      {/* Plan 1, la matière du fond : semis de points et deux grands
          cercles à peine détachés du noir. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20 opacity-[0.35]"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(240,238,233,0.22) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-24 -z-20 h-[26rem] w-[26rem] rounded-full border-[3rem] border-craie/[0.04]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 left-[18%] -z-20 h-[32rem] w-[32rem] rounded-full border-[4rem] border-craie/[0.03]"
      />

      {/* Plan 2, la bande orange, verticale et pleine hauteur, sur grand
          écran seulement. En dessous, le texte passe sous la photo et la
          bande se retrouvait derrière lui : le prix et le bouton
          Réserver, orange eux aussi, s'y fondaient au point de
          disparaître. Le téléphone garde donc le fond sombre de
          l'ordinateur, sur lequel ils ressortent. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-[54%] -z-10 hidden w-[20%] bg-orange-signal lg:block"
      />

      <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:gap-0 lg:py-28">
        {/* Plan 3, le vélo à cheval sur la bande. Premier dans le
            balisage : c'est le sujet, et un lecteur d'écran comme un
            téléphone le rencontrent d'abord. Sur tablette, `w-full` garde
            sa place pendant le chargement de la photo : centré par ses
            marges, un élément de grille se réduit sinon à son contenu. */}
        <VeloTilt
          source="/images/micke-lindstrom-Vz4O-jhHvfk-unsplash.jpg"
          alt="Vélo vu de profil"
          largeur={3640}
          hauteur={4200}
          surFondSombre
          rotationEntree={-18}
          fusionEcran
          className="-mx-5 sm:mx-auto sm:w-full sm:max-w-md lg:order-2 lg:mx-0 lg:max-w-none lg:-ml-24 lg:w-[calc(100%+10rem)]"
        />

        <div className="relative z-10 max-w-xl lg:order-1">
          <p className="etiquette text-orange-signal">Le parc Bike Land</p>

          <h2 className="mt-4 titre-editorial text-[clamp(2rem,5vw,3.6rem)]">
            Des machines
            <br />
            prêtes à rouler
          </h2>

          {/* La fourchette des prix à l'heure, du Classique au Prestige : le
              client situe d'un coup d'œil l'amplitude du parc. Un prix
              barré ressemblait à une promotion. Rien quand la location
              libre est fermée en ligne. */}
          {locationLibre && (
            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {prixMaximum > prixMinimum && (
                <>
                  <span className="text-[0.95rem] text-craie/70">de</span>
                  <span className="font-display text-[2rem] font-extrabold leading-none tabular-nums text-orange-signal">
                    {formatNombre(prixMinimum)}
                  </span>
                  <span className="text-[0.95rem] text-craie/70">à</span>
                </>
              )}
              <span className="font-display text-[2rem] font-extrabold leading-none tabular-nums text-orange-signal">
                {formatNombre(prixMaximum)}&nbsp;F
              </span>
              <span className="text-[0.88rem] text-craie/70">l&apos;heure, frais compris</span>
            </p>
          )}

          <p className="mt-5 max-w-md text-[1.02rem] leading-relaxed text-craie/85">
            Chaque vélo est révisé entre deux sorties&nbsp;: freins, pression, transmission. Vous le
            recevez réglé à votre taille, avec casque, antivol et kit de réparation.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <BoutonLien href={locationLibre ? "/velos" : "/produits"} variante="primaire" taille="lg">
              {locationLibre ? "Réserver" : "Voir nos sorties"}
            </BoutonLien>
            <BoutonLien
              href="/comment-ca-marche"
              variante="contour"
              taille="lg"
              className="text-craie"
            >
              Comment ça marche
            </BoutonLien>
          </div>
        </div>
      </div>
    </section>
  );
}
