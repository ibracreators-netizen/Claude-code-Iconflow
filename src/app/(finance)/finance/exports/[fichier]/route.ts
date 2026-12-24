import { exportResponse } from "@/lib/finance/exports-server";

/** Téléchargement : /finance/exports/factures?periode=2026-12. Le droit, la période et les refus en français sont dans exportResponse. */
export async function GET(req: Request, { params }: { params: Promise<{ fichier: string }> }) {
  return exportResponse((await params).fichier, new URL(req.url).searchParams.get("periode"));
}
