"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ChampPrenom, usePrenomRetenu } from "@/components/admin/ChampPrenom";
import { CODE_LOCATION_LIBRE } from "@/data/offres";
import { formatDate } from "@/lib/format";
import type { FormuleFermee, JourFerme } from "@/lib/types";

export interface CreneauPilote {
  code: string;
  libelle: string;
  horaire: string;
  actif: boolean;
  /** Le prochain départ proposé aux clients, quand le créneau est ouvert. */
  prochainDepart?: string;
  /** Ce que dit la ligne quand l'état ordinaire ne suffit pas (heure limite passée). */
  remarque?: string;
  /**
   * Un départ sur commande (Gbashi bike) : il ne se réserve pas en ligne,
   * la ligne le dit, sans bouton pour l'ouvrir ou le fermer.
   */
  surCommande?: boolean;
  /**
   * Les mots de la ligne quand « Ouvert / Fermé » ne conviennent pas : un
   * interrupteur (les offres de groupe) s'active et se désactive.
   */
  mots?: { actif: string; inactif: string; ouvrir: string; fermer: string };
  /** Une question posée avant d'ouvrir, quand ouvrir change beaucoup pour les clients. */
  confirmationOuverture?: string;
  /** La question posée avant de fermer un interrupteur, à la place de la phrase ordinaire. */
  confirmationFermeture?: string;
}

const LIBELLES_FORMULE: Record<FormuleFermee, string> = {
  "road-trip": "Road trip",
  "location-libre": "Location libre",
  toutes: "Toutes les formules",
};

/**
 * Ouvrir et fermer la réservation, sans passer par le code.
 *
 * Deux usages. Un créneau de road trip se ferme pour toutes les semaines :
 * le samedi quand il est complet parce que des places ont été vendues
 * en espèces, et il se rouvre d'un clic. Gbashi bike, le dimanche, se
 * commande sur WhatsApp : sa ligne le dit, sans bouton. L'inscription en ligne à Octobre
 * rose se ferme de même, le temps de la campagne. Un jour précis se ferme
 * quand il est complet, pour le road trip, la location libre ou les deux.
 *
 * Fermer n'annule rien : les réservations déjà prises restent valables,
 * seules les nouvelles sont refusées. Le panneau le dit, pour que
 * personne n'hésite à fermer de peur de perdre un client.
 */
export function PilotageOuverture({
  creneaux,
  joursFermes,
  aujourdhui,
}: {
  creneaux: CreneauPilote[];
  joursFermes: JourFerme[];
  /** Aujourd'hui à Cotonou, pour borner le choix de date. */
  aujourdhui: string;
}) {
  const routeur = useRouter();
  const [enCours, demarrerTransition] = useTransition();
  const { prenom, setPrenom, retenir } = usePrenomRetenu();
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [formule, setFormule] = useState<FormuleFermee>("road-trip");
  const [motif, setMotif] = useState("");

  const envoyer = async (cle: string, corps: object) => {
    setEnvoi(cle);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/ouverture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const donnees = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(donnees.erreur ?? "Le réglage n'a pas pu être enregistré.");
        return false;
      }
      retenir();
      demarrerTransition(() => routeur.refresh());
      return true;
    } catch {
      setErreur("Pas de réseau. Réessayez quand la connexion revient.");
      return false;
    } finally {
      setEnvoi(null);
    }
  };

  const fermerJour = async () => {
    const ok = await envoyer("fermer", { action: "fermer", date, formule, motif: motif || undefined });
    if (ok) {
      setDate("");
      setMotif("");
    }
  };

  const occupe = (cle: string) => envoi === cle || enCours;

  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-2 lg:items-start">
      {/* ------------------------------------------- Créneaux du road trip */}
      {/* Une requête de conteneur : le badge et le bouton passent à droite
          seulement si la carte est assez large, sous le texte sinon, et
          jamais en zigzag d'une ligne à l'autre. */}
      <div className="@container rounded-[var(--radius-carte)] border border-noir-piste/8 bg-white p-6">
        <h3 className="text-[0.95rem] font-semibold">Départs proposés en ligne</h3>
        <p className="mt-1 text-[0.82rem] leading-relaxed text-gris-cadre">
          Un départ fermé ne se réserve plus en ligne, toutes les semaines, jusqu&apos;à ce que
          vous le rouvriez. Le site l&apos;affiche «&nbsp;Sold out&nbsp;» au lieu de le retirer.
          {creneaux.some((c) => c.code === CODE_LOCATION_LIBRE) &&
            " La location libre fermée, elle, disparaît du site ; le comptoir la vend toujours."}
        </p>
        {creneaux.some((c) => c.mots) && (
          <div className="mt-4 max-w-xs">
            <ChampPrenom
              id="prenom-pilotage"
              valeur={prenom}
              onChange={setPrenom}
              aide="Il signe le journal quand vous réglez les offres de groupe ou la location libre en ligne. Retenu sur ce téléphone."
            />
          </div>
        )}
        <ul className="mt-4 divide-y divide-noir-piste/10">
          {creneaux.map((c) => (
            <li key={c.code} className="flex flex-col items-start gap-3 py-3 @md:flex-row @md:items-center @md:justify-between">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {c.libelle}, {c.horaire}
                </p>
                <p className="text-[0.8rem] text-gris-cadre">
                  {c.remarque
                    ? c.remarque
                    : c.actif
                    ? c.prochainDepart
                      ? `Ouvert. Prochain départ proposé : ${formatDate(c.prochainDepart)}.`
                      : "Ouvert, mais toutes les dates proches sont fermées."
                    : "Fermé : affiché « Sold out » sur le site."}
                </p>
              </div>
              {c.surCommande ? (
                <span className="shrink-0 rounded-full bg-orange-signal/15 px-2.5 py-1 text-[0.75rem] font-semibold text-orange-sourd">
                  Sur commande
                </span>
              ) : (
              <div className="flex shrink-0 items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-1 text-[0.75rem] font-semibold ${
                    c.actif ? "bg-vert-lagune/15 text-vert-lagune" : "bg-craie-ombre text-noir-piste"
                  }`}
                >
                  {c.actif ? (c.mots?.actif ?? "Ouvert") : (c.mots?.inactif ?? "Fermé")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    // Le prénom affiché au-dessus signe le journal ; sans prénom, « admin ».
                    const signe = `Signé au journal : ${prenom.trim() || "admin"}.`;
                    if (c.mots) {
                      // Un interrupteur (les offres de groupe) se confirme dans les deux sens.
                      const question = c.actif
                        ? (c.confirmationFermeture ?? `${c.mots.fermer} : ${c.libelle} ? Les clients ne les verront plus.`)
                        : (c.confirmationOuverture ?? `${c.mots.ouvrir} : ${c.libelle} ?`);
                      if (!window.confirm(`${question}

${signe}`)) return;
                    } else if (!c.actif && c.confirmationOuverture && !window.confirm(c.confirmationOuverture)) {
                      // Ouvrir ce qui change beaucoup pour les clients se confirme.
                      return;
                    }
                    void envoyer(c.code, {
                      action: "creneau",
                      code: c.code,
                      actif: !c.actif,
                      ...(prenom.trim() ? { prenom: prenom.trim() } : {}),
                    });
                  }}
                  disabled={occupe(c.code)}
                  className={`min-h-11 rounded-[var(--radius-bouton)] px-4 py-2 text-[0.82rem] font-semibold transition-opacity disabled:opacity-40 ${
                    c.actif
                      ? "border border-noir-piste/25 hover:bg-noir-piste/5"
                      : "bg-orange-signal text-noir-piste hover:opacity-85"
                  }`}
                >
                  {envoi === c.code
                    ? "…"
                    : c.actif
                      ? (c.mots?.fermer ?? "Fermer")
                      : (c.mots?.ouvrir ?? "Ouvrir")}
                </button>
              </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* ---------------------------------------------------- Jours fermés */}
      <div className="rounded-[var(--radius-carte)] border border-noir-piste/8 bg-white p-6">
        <h3 className="text-[0.95rem] font-semibold">Fermer un jour complet</h3>
        <p className="mt-1 text-[0.82rem] leading-relaxed text-gris-cadre">
          Pour un jour déjà rempli autrement, par exemple avec des réservations prises en espèces.
          Les réservations déjà faites ce jour-là restent valables. Fermé au road trip, ce jour
          s&apos;affiche «&nbsp;Sold out&nbsp;» sur le site dès qu&apos;il devient le prochain départ.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <label className="block">
            <span className="text-[0.78rem] font-semibold text-gris-cadre">Jour</span>
            <input
              type="date"
              min={aujourdhui}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 h-11 w-full rounded-[var(--radius-bouton)] border border-noir-piste/20 px-3 text-[0.88rem] pointer-fine:h-10"
            />
          </label>
          <label className="block">
            <span className="text-[0.78rem] font-semibold text-gris-cadre">Ce qui est fermé</span>
            <select
              value={formule}
              onChange={(e) => setFormule(e.target.value as FormuleFermee)}
              className="mt-1 h-11 w-full rounded-[var(--radius-bouton)] border border-noir-piste/20 bg-white px-3 text-[0.88rem] pointer-fine:h-10"
            >
              {(Object.keys(LIBELLES_FORMULE) as FormuleFermee[]).map((f) => (
                <option key={f} value={f}>
                  {LIBELLES_FORMULE[f]}
                </option>
              ))}
            </select>
          </label>
          <label className="block sm:col-span-2 lg:col-span-1 xl:col-span-2">
            <span className="text-[0.78rem] font-semibold text-gris-cadre">Motif, facultatif</span>
            <input
              type="text"
              value={motif}
              maxLength={120}
              onChange={(e) => setMotif(e.target.value)}
              placeholder="Complet au comptoir"
              className="mt-1 h-11 w-full rounded-[var(--radius-bouton)] border border-noir-piste/20 px-3 text-[0.88rem] pointer-fine:h-10"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={fermerJour}
          disabled={!date || occupe("fermer")}
          className="mt-4 min-h-11 rounded-[var(--radius-bouton)] bg-noir-piste px-5 py-2.5 text-[0.85rem] font-semibold text-craie transition-opacity hover:opacity-85 disabled:opacity-40"
        >
          {envoi === "fermer" ? "Enregistrement…" : "Fermer ce jour"}
        </button>

        {joursFermes.length > 0 && (
          <ul className="mt-5 divide-y divide-noir-piste/10 border-t border-noir-piste/10">
            {joursFermes.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">{formatDate(j.date)}</p>
                  <p className="text-[0.8rem] text-gris-cadre">
                    {LIBELLES_FORMULE[j.formule]} fermé{j.motif ? ` · ${j.motif}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => envoyer(j.id, { action: "rouvrir", id: j.id })}
                  disabled={occupe(j.id)}
                  className="lien-souligne cible-elargie text-[0.82rem] font-semibold text-orange-sourd disabled:opacity-40"
                >
                  {envoi === j.id ? "…" : "Rouvrir"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {erreur && (
        <p
          role="alert"
          className="rounded-[var(--radius-carte)] border-l-4 border-orange-signal bg-orange-signal/10 px-4 py-3 text-[0.86rem] lg:col-span-2"
        >
          {erreur}
        </p>
      )}
    </div>
  );
}
