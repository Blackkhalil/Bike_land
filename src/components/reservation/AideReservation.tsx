import { classesBouton } from "@/components/Bouton";
import { ASSISTANCE_RESERVATION } from "@/lib/assistance";

/**
 * « Un problème avec votre réservation ? » : le numéro du responsable, à
 * appeler ou à qui écrire en décrivant le problème (demande du responsable,
 * 30 novembre 2026).
 *
 * - `ligne` : une phrase discrète, sous l'attente du paiement.
 * - `carte` : un encart avec les boutons Appeler et Envoyer un SMS, sur la
 *   page de suivi, la recherche de réservation et la page Contact.
 */
export function AideReservation({
  variante = "ligne",
  fond = "clair",
  className = "",
}: {
  variante?: "ligne" | "carte";
  /** `sombre` sur un fond noir : texte clair. */
  fond?: "clair" | "sombre";
  className?: string;
}) {
  const sombre = fond === "sombre";
  const numero = (
    <a
      href={`tel:${ASSISTANCE_RESERVATION.lien}`}
      className="whitespace-nowrap font-semibold underline decoration-current/40 underline-offset-2"
    >
      {ASSISTANCE_RESERVATION.telephone}
    </a>
  );

  if (variante === "ligne") {
    return (
      <p className={`text-[0.8rem] leading-snug ${sombre ? "text-craie/75" : "text-noir-piste/80"} ${className}`}>
        Un problème avec votre réservation&nbsp;? Appelez ou envoyez un SMS au {numero} en décrivant votre
        problème.
      </p>
    );
  }

  return (
    <div
      className={`rounded-[var(--radius-carte)] border px-5 py-5 ${
        sombre ? "border-craie/20 text-craie" : "border-noir-piste/15 bg-white text-noir-piste"
      } ${className}`}
    >
      <p className="etiquette opacity-75">Un problème avec votre réservation&nbsp;?</p>
      <p className={`mt-2 text-[0.92rem] leading-relaxed ${sombre ? "text-craie/80" : "text-noir-piste/85"}`}>
        Appelez ou envoyez un SMS au {numero} en décrivant votre problème&nbsp;: la date, l&apos;offre
        et, si vous l&apos;avez, votre référence (BL-…).
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <a href={`tel:${ASSISTANCE_RESERVATION.lien}`} className={classesBouton(sombre ? "clair" : "primaire", "md")}>
          Appeler
        </a>
        <a href={`sms:${ASSISTANCE_RESERVATION.lien}`} className={classesBouton("contour", "md", sombre ? "text-craie" : "")}>
          Envoyer un SMS
        </a>
      </div>
    </div>
  );
}
