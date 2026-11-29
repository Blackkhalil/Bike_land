import { NextResponse } from "next/server";
import { z } from "zod";

import { GRILLE_HORAIRE } from "@/data/offres";
import { estDateISOValide } from "@/lib/dates";
import { heuresDuJourEnLigne } from "@/lib/ouverture";

/**
 * Les heures de départ de la location libre en ligne pour un jour, durée
 * par durée.
 *
 * Elles dépendent des réservations : le samedi et le dimanche, la location
 * libre part dès 7 h tant qu'aucune sortie en groupe (road trip, Gbashi
 * bike) n'est réservée ce matin-là ; une sortie réservée prend ses heures.
 * Le tunnel les demande donc au serveur, à l'ouverture puis chaque minute,
 * au lieu de les calculer seul. Le serveur les revérifie à l'envoi, et la
 * transaction qui écrit relit les sorties réservées.
 *
 * Aucune heure quand la location libre en ligne est fermée (`ouverte` faux),
 * ou le jour fermé à la location libre depuis le tableau de bord.
 */
const schema = z.object({
  date: z.string().refine(estDateISOValide, "Date attendue au format AAAA-MM-JJ."),
  gamme: z.enum(["CLASSIQUE", "PREMIUM", "PRESTIGE"]).optional(),
});

export async function POST(requete: Request) {
  const analyse = schema.safeParse(await requete.json().catch(() => null));
  if (!analyse.success) {
    return NextResponse.json({ erreur: "Requête invalide." }, { status: 400 });
  }
  const { date, gamme } = analyse.data;
  const durees = GRILLE_HORAIRE[gamme ?? "CLASSIQUE"].map((palier) => palier.heures);

  try {
    return NextResponse.json(await heuresDuJourEnLigne(date, durees));
  } catch (erreur) {
    // La base n'a pas répondu : on ne prétend pas que des heures sont
    // libres. Le tunnel garde celles qu'il a, et le serveur tranche à l'envoi.
    console.error("[disponibilite/heures] lecture impossible", erreur);
    return NextResponse.json(
      { erreur: "Vérification impossible pour le moment. Réessayez dans un instant." },
      { status: 503 },
    );
  }
}
