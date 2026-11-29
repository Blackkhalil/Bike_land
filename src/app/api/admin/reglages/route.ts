import { NextResponse } from "next/server";
import { z } from "zod";

import { DUREES_LOCATION_LIBRE, GAMMES, heureAuBenin } from "@/data/offres";
import { schemaReglagesLocationLibre, schemaReglagesPadel, type ReglagesLocationLibre } from "@/data/reglages";
import { sessionAdminValide } from "@/lib/admin";
import { depot } from "@/lib/db";
import { formatXof } from "@/lib/format";
import { auteurAdmin } from "@/lib/journal";
import { rafraichirSitePublic } from "@/lib/rafraichir";
import { enregistrerReglages, lireReglages } from "@/lib/reglages";
import { schemaPrenom } from "@/lib/saisie-admin";

/**
 * Enregistrer les réglages d'un produit, depuis la page Réglages des
 * produits : l'heure, les jours, le prix, le nombre de personnes, la date
 * d'ouverture, le délai de réservation.
 *
 * Le réglage est validé ici, champ par champ, avant d'être rangé : un prix
 * ou une heure impossible ne doit jamais atteindre le site. Ensuite, le site
 * public se régénère, pour que le nouveau réglage s'y voie tout de suite.
 * Les réservations déjà prises gardent l'horaire et le prix payés.
 */
const schema = z.discriminatedUnion("produit", [
  z.object({ produit: z.literal("padel"), reglages: schemaReglagesPadel }),
  // La location libre : ses heures en ligne, sa caution et sa grille. Son
  // ouverture en ligne se règle par l'interrupteur (/api/admin/ouverture).
  z.object({ produit: z.literal("locationLibre"), reglages: schemaReglagesLocationLibre, prenom: z.string().max(80).optional() }),
]);

export async function POST(requete: Request) {
  if (!(await sessionAdminValide())) {
    return NextResponse.json({ erreur: "Accès refusé." }, { status: 401 });
  }

  const analyse = schema.safeParse(await requete.json().catch(() => null));
  if (!analyse.success) {
    const champs: Record<string, string> = {};
    for (const probleme of analyse.error.errors) {
      const champ = probleme.path.slice(1).join(".") || "general";
      champs[champ] ??= probleme.message;
    }
    return NextResponse.json(
      { erreur: "Certains réglages ne conviennent pas : voyez les champs signalés.", champs },
      { status: 422 },
    );
  }

  if (analyse.data.produit === "locationLibre") {
    const reglages = analyse.data.reglages;
    try {
      const avant = (await lireReglages()).locationLibre;
      await enregistrerReglages("locationLibre", reglages);
      // Ce qui a changé se trace au journal, signé du prénom retenu.
      const changements = changementsLocationLibre(avant, reglages);
      if (changements.length > 0) {
        const prenom = schemaPrenom.safeParse(analyse.data.prenom);
        await depot
          .journaliser({
            type: "reglages-location-libre",
            details: { changements },
            auteur: auteurAdmin(prenom.success ? prenom.data : undefined),
          })
          .catch((erreur) => console.error("[admin/reglages] location libre réglée, journal non écrit", erreur));
      }
    } catch (erreur) {
      console.error("[admin/reglages] enregistrement impossible", erreur);
      return NextResponse.json(
        { erreur: "Le réglage n'a pas pu être enregistré. Réessayez dans un instant." },
        { status: 500 },
      );
    }
    await rafraichirSitePublic();
    return NextResponse.json({ ok: true, reglages });
  }

  // Les dates programmées déjà passées ne servent plus : on ne les garde pas.
  const aujourdhui = heureAuBenin().date;
  const reglages = { ...analyse.data.reglages, dates: analyse.data.reglages.dates.filter((date) => date >= aujourdhui) };

  try {
    await enregistrerReglages(analyse.data.produit, reglages);
  } catch (erreur) {
    console.error("[admin/reglages] enregistrement impossible", erreur);
    return NextResponse.json(
      { erreur: "Le réglage n'a pas pu être enregistré. Réessayez dans un instant." },
      { status: 500 },
    );
  }

  await rafraichirSitePublic();
  return NextResponse.json({ ok: true, reglages });
}

/**
 * Ce qui change d'un réglage de la location libre à l'autre, une ligne par
 * champ : « Premier départ le week-end : 7 h → 6 h », « Premium, 2 h :
 * 3 125 F → 3 000 F ».
 */
function changementsLocationLibre(avant: ReglagesLocationLibre, apres: ReglagesLocationLibre): string[] {
  const lignes: string[] = [];
  const heure = (h: number) => `${h} h`;
  const libelles: [keyof ReglagesLocationLibre, string][] = [
    ["premierDepartSemaine", "Premier départ en semaine"],
    ["premierDepartWeekend", "Premier départ le week-end"],
    ["dernierDepart", "Dernier départ"],
    ["retourAuPlusTard", "Retour au plus tard"],
  ];
  for (const [champ, libelle] of libelles) {
    if (avant[champ] !== apres[champ]) lignes.push(`${libelle} : ${heure(avant[champ] as number)} → ${heure(apres[champ] as number)}`);
  }
  if (avant.cautionXof !== apres.cautionXof) {
    lignes.push(`Caution par vélo : ${formatXof(avant.cautionXof)} → ${formatXof(apres.cautionXof)}`);
  }
  for (const gamme of GAMMES) {
    for (const heures of DUREES_LOCATION_LIBRE) {
      const prixAvant = avant.grille[gamme.code].find((palier) => palier.heures === heures)?.prixXof;
      const prixApres = apres.grille[gamme.code].find((palier) => palier.heures === heures)?.prixXof;
      if (prixAvant !== prixApres) {
        const enClair = (prix?: number) => (prix === undefined ? "non proposé" : formatXof(prix));
        lignes.push(`${gamme.nom}, ${heures} h : ${enClair(prixAvant)} → ${enClair(prixApres)}`);
      }
    }
  }
  return lignes;
}
