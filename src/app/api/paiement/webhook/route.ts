import { NextResponse } from "next/server";

import { confirmerParSasPay, noterPaiementSansReservation } from "@/lib/paiement-confirmation";
import {
  referenceDepuisCharge,
  signatureWebhookValide,
  verifierPaiement,
} from "@/lib/saspay";

/**
 * Notification de paiement envoyée par SasPay.
 *
 * C'est le filet de sécurité du parcours : si le client valide sur son
 * téléphone puis ferme son navigateur, personne ne revient nous dire que
 * l'argent est arrivé. SasPay, lui, nous prévient.
 *
 * Trois protections, dans cet ordre :
 *
 *  1. **Secret obligatoire.** Sans `SASPAY_WEBHOOK_SECRET` configuré chez
 *     nous, la route refuse tout. Un webhook non authentifié est une
 *     porte ouverte, pas une commodité.
 *  2. **Signature HMAC-SHA256 vérifiée sur le corps brut**, avec contrôle
 *     de l'horodatage (cf. `signatureWebhookValide`), pour tout événement
 *     de paiement. C'est ce qui interdit de rejouer aujourd'hui une
 *     notification interceptée hier. Les autres événements (le test de
 *     SasPay, les retraits) ne touchent à rien : ils sont accusés, signés
 *     ou non, pour que SasPay puisse vérifier l'adresse d'un webhook neuf.
 *  3. **Le contenu de la notification n'est jamais cru.** On n'en retient
 *     que l'identifiant du paiement, puis on redemande à SasPay ce qu'il
 *     en est. Quelqu'un qui devinerait le secret ne pourrait donc
 *     toujours pas fabriquer un paiement.
 *
 * Codes de retour : 200 dès que la situation est tranchée, y compris
 * pour un refus, afin que SasPay cesse de rejouer. Le 500 est réservé
 * aux pannes transitoires, les seules qu'un nouvel essai peut résoudre.
 */
export async function POST(requete: Request) {
  if (!process.env.SASPAY_WEBHOOK_SECRET) {
    console.error(
      "[webhook] SASPAY_WEBHOOK_SECRET absent : notification refusée. " +
        "Tant qu'il n'est pas défini, aucune réservation ne peut être confirmée par cette route.",
    );
    return NextResponse.json({ erreur: "Webhook non configuré." }, { status: 503 });
  }

  // Le corps est lu en texte, et une seule fois : la signature porte sur
  // les octets reçus. Le relire après `json()` donnerait une chaîne
  // re-sérialisée, dont la signature ne correspondrait plus.
  const corpsBrut = await requete.text();

  const controle = signatureWebhookValide({
    corpsBrut,
    signature: requete.headers.get("x-webhook-signature"),
    horodatage: requete.headers.get("x-webhook-timestamp"),
  });

  const enveloppe = (() => {
    try {
      return JSON.parse(corpsBrut) as { event?: unknown; data?: Record<string, unknown> } | null;
    } catch {
      return null;
    }
  })();
  const evenement = typeof enveloppe?.event === "string" ? enveloppe.event : "";

  // Seuls les paiements (« transaction.… ») peuvent confirmer une
  // réservation : eux seuls exigent la signature, juste après. SasPay
  // envoie aussi son test, des retraits et des transferts, qui ne
  // concernent pas les réservations. On les accuse sans rien faire, signés
  // ou non. Une erreur les ferait rejouer en boucle. Et surtout, quand on
  // crée un webhook ou qu'on change son secret, SasPay vérifie l'adresse
  // par une notification signée avec le nouveau secret, que le site ne
  // connaît pas encore : la refuser bloquait la création (« Cet endpoint
  // webhook ne répond pas correctement », constaté le 8 décembre 2026).
  if (enveloppe && !evenement.startsWith("transaction.")) {
    const nom = evenement.replace(/[^\w.:-]/g, "?").slice(0, 60) || "sans type";
    if (!controle.valide) {
      console.warn(
        `[webhook] « ${nom} » accusé et ignoré, signature non reconnue (${controle.raison}) ` +
          "Si le webhook vient d'être créé ou son secret changé chez SasPay, mettez le nouveau secret dans SASPAY_WEBHOOK_SECRET.",
      );
    } else if (evenement === "webhook.test") {
      console.info("[webhook] test SasPay reçu, signature valide.");
    }
    return NextResponse.json({ recu: true, confirme: false, raison: "hors-sujet" });
  }

  if (!controle.valide) {
    console.warn(`[webhook] notification rejetée : ${controle.raison}`);
    return NextResponse.json({ erreur: "Signature invalide." }, { status: 401 });
  }

  if (!enveloppe) {
    return NextResponse.json({ erreur: "Corps illisible." }, { status: 400 });
  }

  const paiementId = enveloppe.data?.id;
  if (typeof paiementId !== "string" || !paiementId) {
    return NextResponse.json({ erreur: "Identifiant de paiement absent." }, { status: 400 });
  }

  const verification = await verifierPaiement(paiementId);

  if (verification.issue === "indisponible") {
    // Seul cas où l'on demande un nouvel essai : l'état est inconnu.
    console.error(`[webhook] vérification impossible (${verification.detail})`);
    return NextResponse.json({ erreur: "Vérification impossible." }, { status: 500 });
  }

  if (verification.issue === "introuvable" || verification.issue === "refusee") {
    console.warn(`[webhook] paiement inconnu de SasPay : ${paiementId}`);
    return NextResponse.json({ recu: true, confirme: false, raison: "introuvable" });
  }

  // Notre référence de réservation voyage dans `metadata`, où nous l'avons
  // mise en poussant le paiement. Si la notification ne la porte pas, on
  // la prend dans la réponse de SasPay à la vérification, qui la renvoie :
  // sans cela, une notification d'un autre format ne confirmerait plus
  // rien, et le client qui a fermé son navigateur aurait payé pour rien.
  const reference = referenceDepuisCharge(enveloppe.data) ?? verification.paiement.reference;
  if (!reference) {
    console.warn(`[webhook] paiement ${paiementId} sans référence de réservation.`);
    // Réussi, il est à rendre : le journal de l'administration le garde.
    await noterPaiementSansReservation(verification.paiement, null);
    return NextResponse.json({ recu: true, confirme: false, raison: "sans-reference" });
  }

  // Un échec ou une annulation n'a rien à confirmer. On le journalise et
  // on accuse réception : la réservation reste en attente de paiement et
  // se libérera d'elle-même au bout du délai du panier.
  if (verification.paiement.statut !== "SUCCESS") {
    console.warn(
      `[webhook] ${reference} : paiement ${paiementId} en ${verification.paiement.statut}.`,
    );
    return NextResponse.json({ recu: true, confirme: false, raison: "non-abouti" });
  }

  // Le lien personnel est refait par la confirmation, à partir de la
  // référence de la réservation trouvée : le webhook ne voit jamais passer
  // le client, et la référence que SasPay renvoie peut s'écrire autrement.
  const resultat = await confirmerParSasPay({ reference, paiement: verification.paiement });

  const confirme = resultat.issue === "confirmee" || resultat.issue === "deja-confirmee";
  return NextResponse.json({ recu: true, confirme, issue: resultat.issue });
}
