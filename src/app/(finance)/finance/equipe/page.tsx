import { redirect } from "next/navigation";

/** Ancienne adresse de « Équipe et accès » : tout est dans Réglages. */
export default function Page() { redirect("/finance/reglages/equipe"); }
