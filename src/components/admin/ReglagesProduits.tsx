"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { ChampPrenom, usePrenomRetenu } from "@/components/admin/ChampPrenom";
import {
  CODE_LOCATION_LIBRE,
  DUREES_LOCATION_LIBRE,
  FRAIS_PAIEMENT_EN_LIGNE_XOF,
  GAMMES,
  type GammeVelo,
} from "@/data/offres";
import { JOURS_RESERVABLES_PADEL, jourCourtPadel, prochainsDepartsPadel } from "@/data/padel-bike";
import {
  DELAI_AVANT_GROUPE_MAX_MINUTES,
  formatDureeHeures,
  formatHeureMinute,
  NOMS_JOURS,
  programmeEnClair,
  type ReglagesLocationLibre,
  type ReglagesPadel,
  type ReglagesProduits as Reglages,
} from "@/data/reglages";
import { ajouterJours } from "@/lib/dates";
import { formatDateAvecJour, formatXof } from "@/lib/format";
import { insecables } from "@/lib/offres-groupe/textes-chat";
import { site } from "@/lib/site";

/** Les jours dans l'ordre de la semaine, lundi d'abord. */
const ORDRE_JOURS = [1, 2, 3, 4, 5, 6, 0];

/**
 * Tant que des changements attendent d'être enregistrés, le navigateur
 * demande confirmation avant de fermer ou de recharger l'onglet. Les liens
 * de l'administration, eux, ne sont pas retenus.
 */
export function useAvertirSiNonEnregistre(modifie: boolean) {
  useEffect(() => {
    if (!modifie) return;
    const avertir = (evenement: BeforeUnloadEvent) => {
      evenement.preventDefault();
    };
    window.addEventListener("beforeunload", avertir);
    return () => window.removeEventListener("beforeunload", avertir);
  }, [modifie]);
}

/**
 * Le message d'un enregistrement refusé est amené à l'écran : avec la barre
 * collante, on enregistre parfois loin de lui. Sa marge du bas le garde
 * au-dessus de la barre. Une réussite se lit dans la barre, sans déplacer
 * la page.
 */
export function useMontrerLeMessage(message: string | null) {
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) zone.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  return zone;
}

/**
 * À poser sur le formulaire : ce qui reçoit le focus avec la touche Tab
 * s'arrête au-dessus de la barre collante. Sans cette marge, le navigateur
 * croyait visible une case cachée derrière elle, et on y tapait sans la voir.
 */
export const FOCUS_AU_DESSUS_DE_LA_BARRE = "[&_:is(a,button,input,select)]:scroll-mb-28";

/** La barre d'enregistrement collée en bas de l'écran : 96 px de haut au plus. */
const BARRE_COLLANTE =
  "sticky bottom-0 z-10 -mx-4 border-t border-noir-piste/10 bg-white px-4 py-3 sm:-mx-6 sm:px-6";

/** À côté du bouton ; en dessous sous 400 px, où le bouton prend presque toute la largeur. */
const ETAT_DE_LA_BARRE = "basis-full text-[0.78rem] font-semibold min-[400px]:flex-1";

/**
 * Le bouton d'enregistrement d'un formulaire de réglages, et où en sont ses
 * changements. La barre reste collée en bas de l'écran tant qu'il faut
 * enregistrer (sur téléphone, le bouton était à plusieurs écrans des
 * cases), puis pour dire que c'est enregistré, là où l'on se trouve.
 */
export function BarreEnregistrement({
  libelle = "Enregistrer",
  modifie,
  aEnregistrer = modifie,
  succes,
  envoi,
  enCours,
}: {
  libelle?: string;
  /** Des changements attendent. */
  modifie: boolean;
  /** Il faut enregistrer, même sans changement : les réglages ne se lisent plus en base. */
  aEnregistrer?: boolean;
  succes: boolean;
  envoi: boolean;
  /** La page se relit, juste après un enregistrement. */
  enCours: boolean;
}) {
  return (
    <div
      className={`mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 ${aEnregistrer || succes ? BARRE_COLLANTE : ""}`}
    >
      <button
        type="submit"
        disabled={!aEnregistrer || envoi || enCours}
        className="min-h-11 rounded-[var(--radius-bouton)] bg-noir-piste px-5 py-2.5 text-[0.85rem] font-semibold text-craie transition-opacity hover:opacity-85 disabled:opacity-40"
      >
        {envoi ? "Enregistrement…" : libelle}
      </button>
      {modifie ? (
        <p className={`${ETAT_DE_LA_BARRE} text-orange-sourd`}>Modifications non enregistrées</p>
      ) : succes ? (
        <p role="status" className={`${ETAT_DE_LA_BARRE} text-vert-lagune`}>
          Enregistré
        </p>
      ) : aEnregistrer ? (
        <p className={`${ETAT_DE_LA_BARRE} text-orange-sourd`}>Réglages à vérifier et à enregistrer</p>
      ) : null}
    </div>
  );
}

/**
 * Les réglages des produits, produit par produit : un formulaire par
 * produit, enregistré d'un geste. Padel bike le premier ; les autres
 * produits viendront s'ajouter ici sur le même modèle.
 */
export function ReglagesProduits({
  reglages,
  parDefaut,
  aujourdhui,
  locationLibreEnLigne,
}: {
  reglages: Reglages;
  parDefaut: Reglages;
  /** Aujourd'hui à Cotonou, pour borner les dates à programmer. */
  aujourdhui: string;
  /** L'interrupteur de la location libre en ligne, le même que sur le tableau de bord. */
  locationLibreEnLigne: boolean;
}) {
  return (
    <div className="mt-8 grid gap-6">
      <CarteLocationLibre
        initial={reglages.locationLibre}
        parDefaut={parDefaut.locationLibre}
        ouverteEnLigne={locationLibreEnLigne}
      />
      <CartePadel initial={reglages.padel} parDefaut={parDefaut.padel} aujourdhui={aujourdhui} />
    </div>
  );
}

/* ------------------------------------------------------- Location libre */

/** Le formulaire de la location libre, en texte comme les champs. Une case de prix vide : durée non proposée. */
interface FormulaireLocation {
  premierDepartSemaine: string;
  premierDepartWeekend: string;
  dernierDepart: string;
  retourAuPlusTard: string;
  cautionXof: string;
  delaiAvantGroupeMinutes: string;
  grille: Record<GammeVelo, Record<string, string>>;
}

function versFormulaireLocation(reglages: ReglagesLocationLibre): FormulaireLocation {
  const grille = Object.fromEntries(
    GAMMES.map((gamme) => [
      gamme.code,
      Object.fromEntries(
        DUREES_LOCATION_LIBRE.map((heures) => {
          const prix = reglages.grille[gamme.code].find((palier) => palier.heures === heures)?.prixXof;
          return [String(heures), prix === undefined ? "" : String(prix)];
        }),
      ),
    ]),
  ) as Record<GammeVelo, Record<string, string>>;
  return {
    premierDepartSemaine: String(reglages.premierDepartSemaine),
    premierDepartWeekend: String(reglages.premierDepartWeekend),
    dernierDepart: String(reglages.dernierDepart),
    retourAuPlusTard: String(reglages.retourAuPlusTard),
    cautionXof: String(reglages.cautionXof),
    delaiAvantGroupeMinutes: String(reglages.delaiAvantGroupeMinutes),
    grille,
  };
}

function versReglagesLocation(formulaire: FormulaireLocation) {
  const nombre = (texte: string) => (texte.trim() === "" ? Number.NaN : Number(texte.replace(/\s/g, "").replace(",", ".")));
  return {
    premierDepartSemaine: nombre(formulaire.premierDepartSemaine),
    premierDepartWeekend: nombre(formulaire.premierDepartWeekend),
    dernierDepart: nombre(formulaire.dernierDepart),
    retourAuPlusTard: nombre(formulaire.retourAuPlusTard),
    cautionXof: nombre(formulaire.cautionXof),
    delaiAvantGroupeMinutes: nombre(formulaire.delaiAvantGroupeMinutes),
    grille: Object.fromEntries(
      GAMMES.map((gamme) => [
        gamme.code,
        DUREES_LOCATION_LIBRE.filter((heures) => formulaire.grille[gamme.code][String(heures)].trim() !== "").map(
          (heures) => ({ heures, prixXof: nombre(formulaire.grille[gamme.code][String(heures)]) }),
        ),
      ]),
    ),
  };
}

function CarteLocationLibre({
  initial,
  parDefaut,
  ouverteEnLigne,
}: {
  initial: ReglagesLocationLibre;
  parDefaut: ReglagesLocationLibre;
  ouverteEnLigne: boolean;
}) {
  const routeur = useRouter();
  const [enCours, demarrerTransition] = useTransition();
  const { prenom, setPrenom, retenir } = usePrenomRetenu();
  const [reference, setReference] = useState(() => versFormulaireLocation(initial));
  const [valeurs, setValeurs] = useState(() => versFormulaireLocation(initial));
  const [envoi, setEnvoi] = useState(false);
  const [bascule, setBascule] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [succes, setSucces] = useState(false);

  const modifie = JSON.stringify(valeurs) !== JSON.stringify(reference);
  useAvertirSiNonEnregistre(modifie);
  const zoneMessage = useMontrerLeMessage(erreur);
  const changer = (champ: Exclude<keyof FormulaireLocation, "grille">, valeur: string) => {
    setValeurs((avant) => ({ ...avant, [champ]: valeur }));
    setSucces(false);
  };
  const changerPrix = (gamme: GammeVelo, heures: number, valeur: string) => {
    setValeurs((avant) => ({
      ...avant,
      grille: { ...avant.grille, [gamme]: { ...avant.grille[gamme], [String(heures)]: valeur } },
    }));
    setSucces(false);
  };

  // Ce que le site dira, tant que les heures sont des heures pleines, dans
  // l'ordre de la journée, et la caution un montant : jamais « dès 7.5 h »
  // ni « départs de 21 h à 20 h ».
  const lu = versReglagesLocation(valeurs);
  const heurePleine = (heure: number) => Number.isInteger(heure) && heure >= 0 && heure <= 23;
  const lisible =
    [lu.premierDepartSemaine, lu.premierDepartWeekend, lu.dernierDepart, lu.retourAuPlusTard].every(heurePleine) &&
    lu.premierDepartSemaine < lu.dernierDepart &&
    lu.premierDepartWeekend < lu.dernierDepart &&
    lu.dernierDepart < lu.retourAuPlusTard &&
    Number.isInteger(lu.cautionXof) &&
    lu.cautionXof >= 0;
  // Les erreurs de la grille, chacune avec sa gamme et sa durée.
  const erreursGrille = Object.entries(erreurs)
    .filter(([champ]) => champ.startsWith("grille"))
    .map(([, message]) => message);

  // L'interrupteur, le même que sur le tableau de bord : un seul état.
  const basculer = async () => {
    const question = ouverteEnLigne
      ? "Fermer la location libre en ligne ? Le site ne la proposera plus. Le comptoir pourra toujours la vendre."
      : "Ouvrir la location libre en ligne ? Les clients pourront de nouveau la réserver sur le site.";
    if (!window.confirm(`${question}\n\nSigné au journal : ${prenom.trim() || "admin"}.`)) return;
    setBascule(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/ouverture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "creneau",
          code: CODE_LOCATION_LIBRE,
          actif: !ouverteEnLigne,
          ...(prenom.trim() ? { prenom: prenom.trim() } : {}),
        }),
      });
      const donnees = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(donnees.erreur ?? "Le réglage n'a pas pu être enregistré.");
        return;
      }
      retenir();
      demarrerTransition(() => routeur.refresh());
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
    } finally {
      setBascule(false);
    }
  };

  const enregistrer = async () => {
    setEnvoi(true);
    setErreur(null);
    setErreurs({});
    setSucces(false);
    try {
      const reponse = await fetch("/api/admin/reglages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          produit: "locationLibre",
          reglages: versReglagesLocation(valeurs),
          ...(prenom.trim() ? { prenom: prenom.trim() } : {}),
        }),
      });
      const donnees = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(donnees.erreur ?? "Le réglage n'a pas pu être enregistré.");
        setErreurs(donnees.champs ?? {});
        return;
      }
      const enregistres = versFormulaireLocation(donnees.reglages as ReglagesLocationLibre);
      setReference(enregistres);
      setValeurs(enregistres);
      setSucces(true);
      retenir();
      demarrerTransition(() => routeur.refresh());
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
    } finally {
      setEnvoi(false);
    }
  };

  // min-w-0 sur la carte : la grille des prix défile dans son cadre, sans
  // élargir la page sur téléphone.
  return (
    <section
      id="reglages-location-libre"
      aria-labelledby="titre-reglages-location-libre"
      className="min-w-0 scroll-mt-24 rounded-[var(--radius-carte)] border border-noir-piste/8 bg-white p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="titre-reglages-location-libre" className="text-[1.05rem] font-semibold">
          Location libre
        </h2>
        <a href={`${site.url}/velos`} target="_blank" rel="noreferrer" className="lien-souligne cible-elargie text-[0.82rem] font-semibold text-orange-sourd">
          Voir les gammes sur le site
        </a>
      </div>
      <p className="mt-1 text-[0.82rem] leading-relaxed text-gris-cadre">
        Le vélo à l&apos;heure, sans accompagnement. Les heures et les prix ci-dessous valent pour la
        réservation en ligne&nbsp;; le comptoir vend aux mêmes prix, {formatXof(FRAIS_PAIEMENT_EN_LIGNE_XOF)} de
        frais de paiement en moins. Les réservations déjà prises gardent leur prix et leur caution.
      </p>

      {/* Le prénom d'abord : il signe au journal l'interrupteur comme les réglages. */}
      <div className="mt-5 max-w-xs">
        <ChampPrenom
          id="prenom-location-libre"
          valeur={prenom}
          onChange={setPrenom}
          aide="Il signe le journal quand vous ouvrez ou fermez la location libre en ligne, et quand vous changez ses réglages. Retenu sur ce téléphone."
        />
      </div>

      {/* L'ouverture en ligne : le même interrupteur que sur le tableau de bord. */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-bouton)] border border-noir-piste/10 p-4">
        <div>
          <p className="text-[0.9rem] font-semibold">Réservation en ligne</p>
          <p className="mt-1 text-[0.78rem] leading-relaxed text-gris-cadre">
            {ouverteEnLigne
              ? "Ouverte : les clients la réservent sur le site. Le comptoir la vend aussi."
              : "Fermée : le site ne la propose plus. Le comptoir la vend toujours, en espèces."}{" "}
            Le même interrupteur que sur le tableau de bord.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-2.5 py-1 text-[0.75rem] font-semibold ${
              ouverteEnLigne ? "bg-vert-lagune/15 text-vert-lagune" : "bg-craie-ombre text-noir-piste"
            }`}
          >
            {ouverteEnLigne ? "Ouverte" : "Fermée"}
          </span>
          <button
            type="button"
            onClick={() => void basculer()}
            disabled={bascule || enCours}
            className={`min-h-11 rounded-[var(--radius-bouton)] px-4 py-2 text-[0.82rem] font-semibold transition-opacity disabled:opacity-40 ${
              ouverteEnLigne ? "border border-noir-piste/25 hover:bg-noir-piste/5" : "bg-orange-signal text-noir-piste hover:opacity-85"
            }`}
          >
            {bascule ? "…" : ouverteEnLigne ? "Fermer" : "Ouvrir"}
          </button>
        </div>
      </div>

      <form
        className="mt-5"
        noValidate
        onSubmit={(evenement) => {
          evenement.preventDefault();
          if (modifie && !envoi) void enregistrer();
        }}
      >
        <fieldset disabled={envoi} className={`m-0 min-w-0 border-0 p-0 ${FOCUS_AU_DESSUS_DE_LA_BARRE}`}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Champ
              id="libre-premier-semaine"
              libelle="Premier départ en semaine (heure)"
              valeur={valeurs.premierDepartSemaine}
              onChange={(v) => changer("premierDepartSemaine", v)}
              erreur={erreurs.premierDepartSemaine}
              inputMode="numeric"
              aide={insecables("Du lundi au vendredi : 8 pour 8 h.")}
            />
            <Champ
              id="libre-premier-weekend"
              libelle="Premier départ le samedi et le dimanche (heure)"
              valeur={valeurs.premierDepartWeekend}
              onChange={(v) => changer("premierDepartWeekend", v)}
              erreur={erreurs.premierDepartWeekend}
              inputMode="numeric"
              aide="Une sortie en groupe réservée ce matin-là garde ses heures."
            />
            <Champ
              id="libre-dernier"
              libelle="Dernier départ (heure)"
              valeur={valeurs.dernierDepart}
              onChange={(v) => changer("dernierDepart", v)}
              erreur={erreurs.dernierDepart}
              inputMode="numeric"
            />
            <Champ
              id="libre-retour"
              libelle="Vélo rendu au plus tard (heure)"
              valeur={valeurs.retourAuPlusTard}
              onChange={(v) => changer("retourAuPlusTard", v)}
              erreur={erreurs.retourAuPlusTard}
              inputMode="numeric"
              aide="Seuls les départs qui rentrent à temps sont proposés."
            />
            <Champ
              id="libre-caution"
              libelle="Caution par vélo (F CFA)"
              valeur={valeurs.cautionXof}
              onChange={(v) => changer("cautionXof", v)}
              erreur={erreurs.cautionXof}
              inputMode="numeric"
              aide="En espèces au départ, rendue au retour du vélo."
            />
            <Champ
              id="libre-delai-groupe"
              libelle="Délai avant un départ en groupe (minutes)"
              valeur={valeurs.delaiAvantGroupeMinutes}
              onChange={(v) => changer("delaiAvantGroupeMinutes", v)}
              erreur={erreurs.delaiAvantGroupeMinutes}
              inputMode="numeric"
              aide={insecables(
                `Le temps de préparer un vélo rendu avant qu'il reparte avec un groupe, en ligne comme au comptoir. De 0 à ${DELAI_AVANT_GROUPE_MAX_MINUTES} : 0, pas de délai.`,
              )}
            />
          </div>

          {/* La grille des prix en ligne : une carte par gamme, quatre cases
              libellées (deux par deux sur téléphone, sans défilement caché).
              Une case vide : la durée n'est pas proposée dans cette gamme ;
              celle d'une heure est obligatoire. */}
          <div className="mt-6 rounded-[var(--radius-bouton)] border border-noir-piste/10 p-3 sm:p-4">
            <p className="text-[0.9rem] font-semibold">Prix en ligne, par gamme et par durée (F CFA)</p>
            <p className="mt-1 text-[0.78rem] leading-relaxed text-gris-cadre">
              Frais du paiement en ligne compris ({formatXof(FRAIS_PAIEMENT_EN_LIGNE_XOF)}). Le prix d&apos;une heure
              est obligatoire&nbsp;: c&apos;est le prix à l&apos;heure que le site annonce. Une autre case vide&nbsp;:
              cette durée n&apos;est pas proposée dans la gamme.
            </p>
            <div className="mt-3 grid gap-3">
              {GAMMES.map((gamme) => (
                <div
                  key={gamme.code}
                  role="group"
                  aria-labelledby={`grille-${gamme.code}`}
                  className="min-w-0 rounded-[var(--radius-bouton)] border border-noir-piste/10 p-3 sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-end sm:gap-3 sm:border-0 sm:p-0"
                >
                  <p id={`grille-${gamme.code}`} className="text-[0.88rem] font-semibold sm:pb-2.5">
                    {gamme.nom}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-0 sm:grid-cols-4 sm:gap-3">
                    {DUREES_LOCATION_LIBRE.map((heures) => {
                      const erreurCase = erreurs[`grille.${gamme.code}.${heures}`];
                      return (
                        <label key={heures} className="block min-w-0">
                          <span className="block text-[0.75rem] text-gris-cadre">
                            {heures}&nbsp;h{heures === 1 ? ", obligatoire" : ""}
                          </span>
                          <input
                            aria-label={`${gamme.nom}, ${heures} h, prix en F CFA`}
                            aria-invalid={erreurCase ? true : undefined}
                            title={erreurCase}
                            inputMode="numeric"
                            value={valeurs.grille[gamme.code][String(heures)]}
                            onChange={(evenement) => changerPrix(gamme.code, heures, evenement.target.value)}
                            className="mt-1 h-11 w-full min-w-0 rounded-[var(--radius-bouton)] border border-noir-piste/20 bg-white px-2 text-[0.88rem] tabular-nums aria-[invalid=true]:border-2 aria-[invalid=true]:border-orange-signal pointer-fine:h-10"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {erreursGrille.length > 0 && (
              <ul className="mt-3 space-y-1 text-[0.78rem] text-orange-sourd">
                {erreursGrille.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
          </div>

          <p className="mt-5 rounded-[var(--radius-bouton)] bg-craie px-4 py-3 text-[0.85rem] leading-relaxed">
            <span className="font-semibold">Sur le site&nbsp;: </span>
            {lisible ? (
              <>
                départs de {lu.premierDepartSemaine}&nbsp;h à {lu.dernierDepart}&nbsp;h en semaine, dès{" "}
                {lu.premierDepartWeekend}&nbsp;h le samedi et le dimanche, vélo rendu à {lu.retourAuPlusTard}&nbsp;h au
                plus tard.{" "}
                {lu.cautionXof > 0
                  ? `Caution de ${formatXof(lu.cautionXof)} par vélo.`
                  : "Aucune caution à laisser au départ."}
                {Number.isInteger(lu.delaiAvantGroupeMinutes) &&
                  lu.delaiAvantGroupeMinutes >= 0 &&
                  lu.delaiAvantGroupeMinutes <= DELAI_AVANT_GROUPE_MAX_MINUTES && (
                    <>
                      {" "}
                      {lu.delaiAvantGroupeMinutes > 0
                        ? `Un vélo loué rentre au moins ${lu.delaiAvantGroupeMinutes} minutes avant le départ d'un groupe qui le prend.`
                        : "Un vélo rendu peut repartir aussitôt avec un groupe."}
                    </>
                  )}
              </>
            ) : (
              "complétez les heures, des heures pleines dans l'ordre de la journée, pour voir ce que le site affichera."
            )}
          </p>

          <div ref={zoneMessage} className="scroll-mb-28">
          {erreur && (
            <p
              role="alert"
              className="mt-4 rounded-[var(--radius-carte)] border-l-4 border-orange-signal bg-orange-signal/10 px-4 py-3 text-[0.86rem]"
            >
              {erreur}
              {erreurs.general ? ` ${erreurs.general}` : ""}
            </p>
          )}
          {succes && !modifie && (
            <p className="mt-4 rounded-[var(--radius-carte)] bg-vert-lagune/12 px-4 py-3 text-[0.86rem] text-vert-lagune">
              Enregistré&nbsp;: le site et le comptoir appliquent maintenant ces réglages.
            </p>
          )}
          </div>

          <BarreEnregistrement modifie={modifie} succes={succes} envoi={envoi} enCours={enCours} />
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-5">
            {modifie && (
              <button
                type="button"
                onClick={() => {
                  setValeurs(reference);
                  setErreurs({});
                  setErreur(null);
                }}
                className="lien-souligne cible-elargie text-[0.82rem] font-semibold"
              >
                Annuler les changements
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setValeurs(versFormulaireLocation(parDefaut));
                setErreurs({});
                setErreur(null);
                setSucces(false);
              }}
              className="lien-souligne cible-elargie text-[0.82rem] font-semibold text-gris-cadre"
            >
              Revenir aux valeurs de départ
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

/** Le formulaire tient ses valeurs en texte, comme les champs ; elles redeviennent des nombres à l'envoi. */
interface FormulairePadel {
  prixXof: string;
  depart: string;
  retour: string;
  dureePadelHeures: string;
  jours: number[];
  dates: string[];
  jourAuChoix: boolean;
  personnesMin: string;
  personnesMax: string;
  ouverture: string;
  clotureHeuresAvant: string;
}

function versFormulaire(reglages: ReglagesPadel): FormulairePadel {
  return {
    prixXof: String(reglages.prixXof),
    depart: reglages.depart.padStart(5, "0"),
    retour: reglages.retour.padStart(5, "0"),
    dureePadelHeures: String(reglages.dureePadelHeures),
    jours: [...reglages.jours],
    dates: [...reglages.dates],
    jourAuChoix: reglages.jourAuChoix,
    personnesMin: String(reglages.personnesMin),
    personnesMax: String(reglages.personnesMax),
    ouverture: reglages.ouverture,
    clotureHeuresAvant: String(reglages.clotureHeuresAvant),
  };
}

function versReglages(formulaire: FormulairePadel) {
  const nombre = (texte: string) => (texte.trim() === "" ? Number.NaN : Number(texte.replace(",", ".")));
  return {
    prixXof: nombre(formulaire.prixXof.replace(/\s/g, "")),
    depart: formulaire.depart,
    retour: formulaire.retour,
    dureePadelHeures: nombre(formulaire.dureePadelHeures),
    jours: formulaire.jours,
    dates: formulaire.dates,
    jourAuChoix: formulaire.jourAuChoix,
    personnesMin: nombre(formulaire.personnesMin),
    personnesMax: nombre(formulaire.personnesMax),
    ouverture: formulaire.ouverture,
    clotureHeuresAvant: nombre(formulaire.clotureHeuresAvant),
  };
}

function CartePadel({
  initial,
  parDefaut,
  aujourdhui,
}: {
  initial: ReglagesPadel;
  parDefaut: ReglagesPadel;
  aujourdhui: string;
}) {
  const routeur = useRouter();
  const [enCours, demarrerTransition] = useTransition();
  const [reference, setReference] = useState(() => versFormulaire(initial));
  const [valeurs, setValeurs] = useState(() => versFormulaire(initial));
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [succes, setSucces] = useState(false);
  // La date à ajouter au programme, tapée ou choisie dans le calendrier.
  const [dateAAjouter, setDateAAjouter] = useState("");
  // L'instant d'ouverture de la page : les prochains départs s'en déduisent.
  const [instant] = useState(() => new Date().getTime());

  const modifie = JSON.stringify(valeurs) !== JSON.stringify(reference);
  useAvertirSiNonEnregistre(modifie);
  const zoneMessage = useMontrerLeMessage(erreur);
  const changer = <C extends keyof FormulairePadel>(champ: C, valeur: FormulairePadel[C]) => {
    setValeurs((avant) => ({ ...avant, [champ]: valeur }));
    setSucces(false);
  };
  const basculerJour = (jour: number) =>
    changer("jours", valeurs.jours.includes(jour) ? valeurs.jours.filter((j) => j !== jour) : [...valeurs.jours, jour]);
  const dateAjoutable = /^\d{4}-\d{2}-\d{2}$/.test(dateAAjouter) && dateAAjouter >= aujourdhui;
  const ajouterDate = () => {
    if (!dateAjoutable) return;
    if (!valeurs.dates.includes(dateAAjouter)) changer("dates", [...valeurs.dates, dateAAjouter].sort());
    setDateAAjouter("");
  };
  const retirerDate = (date: string) => changer("dates", valeurs.dates.filter((d) => d !== date));
  // Les dates passées ne comptent plus : le serveur les retire à l'enregistrement.
  const datesAVenir = valeurs.dates.filter((date) => date >= aujourdhui);

  // Ce que le site dira, tant que les valeurs se lisent.
  const lu = versReglages(valeurs);
  const lisible =
    /^\d{2}:\d{2}$/.test(lu.depart) &&
    /^\d{2}:\d{2}$/.test(lu.retour) &&
    [lu.prixXof, lu.dureePadelHeures, lu.personnesMin, lu.personnesMax, lu.clotureHeuresAvant].every(Number.isFinite) &&
    /^\d{4}-\d{2}-\d{2}$/.test(lu.ouverture);
  // Les prochains départs que donneront ces réglages.
  const prochains = lisible ? prochainsDepartsPadel({ ...lu, dates: datesAVenir }, instant, 5) : [];

  const enregistrer = async () => {
    setEnvoi(true);
    setErreur(null);
    setErreurs({});
    setSucces(false);
    try {
      const reponse = await fetch("/api/admin/reglages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ produit: "padel", reglages: versReglages(valeurs) }),
      });
      const donnees = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(donnees.erreur ?? "Le réglage n'a pas pu être enregistré.");
        setErreurs(donnees.champs ?? {});
        return;
      }
      const enregistres = versFormulaire(donnees.reglages as ReglagesPadel);
      setReference(enregistres);
      setValeurs(enregistres);
      setSucces(true);
      demarrerTransition(() => routeur.refresh());
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <section
      aria-labelledby="reglages-padel"
      className="rounded-[var(--radius-carte)] border border-noir-piste/8 bg-white p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="reglages-padel" className="text-[1.05rem] font-semibold">
          Padel bike
        </h2>
        {/* Lien complet : l'administration peut avoir sa propre adresse. */}
        <a href={`${site.url}/padel-bike`} target="_blank" rel="noreferrer" className="lien-souligne cible-elargie text-[0.82rem] font-semibold text-orange-sourd">
          Voir la page sur le site
        </a>
      </div>
      <p className="mt-1 text-[0.82rem] leading-relaxed text-gris-cadre">
        À vélo jusqu&apos;au terrain de padel, puis le padel. Réservé en ligne sur sa page, et vendu au
        comptoir aux mêmes heure et prix. Pour fermer la réservation en ligne un moment, utilisez
        «&nbsp;Ouverture des réservations&nbsp;» sur le tableau de bord.
      </p>

      <form
        className="mt-5"
        noValidate
        onSubmit={(evenement) => {
          evenement.preventDefault();
          if (modifie && !envoi) void enregistrer();
        }}
      >
        {/* Rien ne se modifie pendant l'enregistrement : la réponse du serveur
            remplace le formulaire, un changement fait entre-temps serait perdu. */}
        <fieldset disabled={envoi} className={`m-0 min-w-0 border-0 p-0 ${FOCUS_AU_DESSUS_DE_LA_BARRE}`}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Champ
            id="padel-prix"
            libelle="Prix par personne (F CFA)"
            valeur={valeurs.prixXof}
            onChange={(v) => changer("prixXof", v)}
            erreur={erreurs.prixXof}
            inputMode="numeric"
            aide={`Le prix en ligne. Au comptoir, en espèces, ${formatXof(FRAIS_PAIEMENT_EN_LIGNE_XOF)} de frais de paiement en moins.`}
          />
          <Champ
            id="padel-depart"
            libelle="Heure du départ à vélo"
            type="time"
            valeur={valeurs.depart}
            onChange={(v) => changer("depart", v)}
            erreur={erreurs.depart}
          />
          <Champ
            id="padel-retour"
            libelle="Heure du retour des vélos"
            type="time"
            valeur={valeurs.retour}
            onChange={(v) => changer("retour", v)}
            erreur={erreurs.retour}
            aide="Les vélos sont bloqués du départ jusqu'à cette heure."
          />
          <Champ
            id="padel-duree"
            libelle="Durée du padel (heures)"
            valeur={valeurs.dureePadelHeures}
            onChange={(v) => changer("dureePadelHeures", v)}
            erreur={erreurs.dureePadelHeures}
            inputMode="decimal"
            aide="Ce que le site annonce : 3, ou 1,5 pour 1 h 30."
          />
          <Champ
            id="padel-min"
            libelle="Personnes au minimum"
            valeur={valeurs.personnesMin}
            onChange={(v) => changer("personnesMin", v)}
            erreur={erreurs.personnesMin}
            inputMode="numeric"
          />
          <Champ
            id="padel-max"
            libelle="Personnes au maximum, par réservation"
            valeur={valeurs.personnesMax}
            onChange={(v) => changer("personnesMax", v)}
            erreur={erreurs.personnesMax}
            inputMode="numeric"
            aide="12 au plus, et jamais plus que de vélos libres."
          />
          <Champ
            id="padel-ouverture"
            libelle="Réservation en ligne à partir du"
            type="date"
            valeur={valeurs.ouverture}
            onChange={(v) => changer("ouverture", v)}
            erreur={erreurs.ouverture}
            aide="À minuit ce jour-là, la page s'ouvre d'elle-même."
          />
          <Champ
            id="padel-cloture"
            libelle="Réservation en ligne jusqu'à (heures avant le départ)"
            valeur={valeurs.clotureHeuresAvant}
            onChange={(v) => changer("clotureHeuresAvant", v)}
            erreur={erreurs.clotureHeuresAvant}
            inputMode="numeric"
            aide="0 : jusqu'à l'heure du départ. Après, le client passe par WhatsApp."
          />
        </div>

        {/* Le programme : Padel bike part certains jours seulement, que
            l'équipe programme ici, chaque semaine ou date par date. */}
        <div className="mt-6 rounded-[var(--radius-bouton)] border border-noir-piste/10 p-3 sm:p-4">
          <p className="text-[0.9rem] font-semibold">Programme des départs</p>
          <p className="mt-1 text-[0.78rem] leading-relaxed text-gris-cadre">
            Padel bike part les jours programmés ici (des jours de chaque semaine, des dates une à
            une, ou les deux) et, si la case est cochée, le jour que le client choisit. Sans rien de
            programmé ni de case cochée, la page annonce des dates bientôt.
          </p>
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-[var(--radius-bouton)] bg-craie px-3 py-3 text-[0.86rem] leading-relaxed">
            <input
              type="checkbox"
              checked={valeurs.jourAuChoix}
              onChange={(evenement) => changer("jourAuChoix", evenement.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#f25c05]"
            />
            <span>
              <span className="font-semibold">Le client peut aussi choisir son jour</span>
              <span className="mt-0.5 block text-[0.78rem] text-gris-cadre">
                Cochée&nbsp;: il réserve le jour qu&apos;il veut, jusqu&apos;à {JOURS_RESERVABLES_PADEL} jours à
                l&apos;avance, en plus des jours programmés. Décochée&nbsp;: seulement les jours programmés.
              </span>
            </span>
          </label>
        <fieldset className="mt-4">
          <legend className="text-[0.78rem] font-semibold text-gris-cadre">Chaque semaine (facultatif)</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {ORDRE_JOURS.map((jour) => {
              const actif = valeurs.jours.includes(jour);
              return (
                <label
                  key={jour}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-bouton)] border px-3 text-[0.85rem] font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-noir-piste ${
                    actif ? "border-orange-signal bg-orange-signal/12" : "border-noir-piste/15 bg-craie"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={actif}
                    onChange={() => basculerJour(jour)}
                    className="h-4 w-4 accent-[#f25c05]"
                  />
                  <span className="first-letter:uppercase">{NOMS_JOURS[jour]}</span>
                </label>
              );
            })}
          </div>
          {erreurs.jours && <p className="mt-1.5 text-[0.78rem] text-orange-sourd">{erreurs.jours}</p>}
        </fieldset>

        <div className="mt-4">
          <label htmlFor="padel-date-programmee" className="text-[0.78rem] font-semibold text-gris-cadre">
            Dates programmées une à une
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              id="padel-date-programmee"
              type="date"
              min={aujourdhui}
              max={ajouterJours(aujourdhui, 365)}
              value={dateAAjouter}
              onChange={(evenement) => setDateAAjouter(evenement.target.value)}
              onKeyDown={(evenement) => {
                if (evenement.key === "Enter") {
                  evenement.preventDefault();
                  ajouterDate();
                }
              }}
              className="h-11 rounded-[var(--radius-bouton)] border border-noir-piste/20 bg-white px-3 text-[0.88rem] pointer-fine:h-10"
            />
            <button
              type="button"
              onClick={ajouterDate}
              disabled={!dateAjoutable}
              className="min-h-11 rounded-[var(--radius-bouton)] bg-orange-signal px-4 text-[0.82rem] font-semibold text-noir-piste transition-opacity hover:opacity-85 disabled:opacity-40 pointer-fine:min-h-10"
            >
              Ajouter cette date
            </button>
          </div>
          {datesAVenir.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Dates programmées">
              {datesAVenir.map((date) => (
                <li
                  key={date}
                  className="flex min-h-10 items-center gap-1 rounded-[var(--radius-bouton)] border border-orange-signal bg-orange-signal/12 pl-3 text-[0.85rem] font-semibold"
                >
                  <span className="first-letter:uppercase">{jourCourtPadel(date)}</span>
                  <button
                    type="button"
                    onClick={() => retirerDate(date)}
                    className="grid h-11 w-11 place-items-center text-[1.1rem] leading-none text-orange-sourd"
                  >
                    <span aria-hidden="true">×</span>
                    <span className="sr-only">Retirer le {formatDateAvecJour(date)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[0.76rem] text-gris-cadre">Aucune date ajoutée.</p>
          )}
          {erreurs.dates && <p className="mt-1.5 text-[0.78rem] text-orange-sourd">{erreurs.dates}</p>}
        </div>
        </div>

        <p className="mt-5 rounded-[var(--radius-bouton)] bg-craie px-4 py-3 text-[0.85rem] leading-relaxed">
          <span className="font-semibold">Sur le site&nbsp;: </span>
          {lisible ? (
            <>
              {programmeEnClair({ jours: lu.jours, dates: datesAVenir, jourAuChoix: lu.jourAuChoix })}, de{" "}
              {formatHeureMinute(lu.depart)} à{" "}
              {formatHeureMinute(lu.retour)},{" "}
              {formatDureeHeures(lu.dureePadelHeures)} de padel, {formatXof(lu.prixXof)} par personne,{" "}
              {lu.personnesMin === lu.personnesMax
                ? `${lu.personnesMin} personnes`
                : `de ${lu.personnesMin} à ${lu.personnesMax} personnes`}
              . Réservation en ligne à partir du {formatDateAvecJour(lu.ouverture)},{" "}
              {lu.clotureHeuresAvant > 0 ? `jusqu'à ${lu.clotureHeuresAvant} h avant le départ` : "jusqu'à l'heure du départ"}.
              <span className="mt-1 block">
                <span className="font-semibold">Prochains départs&nbsp;: </span>
                {lu.jourAuChoix
                  ? "chaque jour, au choix du client."
                  : prochains.length > 0
                    ? prochains.map((date) => jourCourtPadel(date)).join(", ")
                    : "aucun pour le moment, programmez des jours ou des dates, ou laissez le client choisir son jour."}
              </span>
            </>
          ) : (
            "complétez les champs pour voir ce que le site affichera."
          )}
        </p>

        <div ref={zoneMessage} className="scroll-mb-28">
        {erreur && (
          <p
            role="alert"
            className="mt-4 rounded-[var(--radius-carte)] border-l-4 border-orange-signal bg-orange-signal/10 px-4 py-3 text-[0.86rem]"
          >
            {erreur}
            {erreurs.general ? ` ${erreurs.general}` : ""}
          </p>
        )}
        {succes && !modifie && (
          <p className="mt-4 rounded-[var(--radius-carte)] bg-vert-lagune/12 px-4 py-3 text-[0.86rem] text-vert-lagune">
            Enregistré&nbsp;: le site et le comptoir appliquent maintenant ces réglages.
          </p>
        )}
        </div>

        <BarreEnregistrement modifie={modifie} succes={succes} envoi={envoi} enCours={enCours} />
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-5">
          {modifie && (
            <button
              type="button"
              onClick={() => {
                setValeurs(reference);
                setErreurs({});
                setErreur(null);
              }}
              className="lien-souligne cible-elargie text-[0.82rem] font-semibold"
            >
              Annuler les changements
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setValeurs(versFormulaire(parDefaut));
              setErreurs({});
              setErreur(null);
              setSucces(false);
            }}
            className="lien-souligne cible-elargie text-[0.82rem] font-semibold text-gris-cadre"
          >
            Revenir aux valeurs de départ
          </button>
        </div>
        </fieldset>
      </form>
    </section>
  );
}

function Champ({
  id,
  libelle,
  valeur,
  onChange,
  type = "text",
  erreur,
  aide,
  inputMode,
}: {
  id: string;
  libelle: string;
  valeur: string;
  onChange: (valeur: string) => void;
  type?: string;
  erreur?: string;
  aide?: string;
  inputMode?: "numeric" | "decimal";
}) {
  return (
    <label className="block" htmlFor={id}>
      <span className="block text-[0.78rem] font-semibold leading-snug text-gris-cadre sm:min-h-[2lh]">{libelle}</span>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        value={valeur}
        onChange={(evenement) => onChange(evenement.target.value)}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={erreur || aide ? `${id}-note` : undefined}
        className={`mt-1 h-11 w-full rounded-[var(--radius-bouton)] border bg-white px-3 text-[0.88rem] tabular-nums pointer-fine:h-10 ${
          erreur ? "border-orange-signal" : "border-noir-piste/20"
        }`}
      />
      {(erreur || aide) && (
        <span id={`${id}-note`} className={`mt-1 block text-[0.75rem] ${erreur ? "text-orange-sourd" : "text-gris-cadre"}`}>
          {erreur ?? aide}
        </span>
      )}
    </label>
  );
}
