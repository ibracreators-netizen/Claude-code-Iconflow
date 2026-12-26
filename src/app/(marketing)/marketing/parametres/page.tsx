import { redirect } from "next/navigation";

/** Ancienne adresse de « Paramètres » : tout est dans Réglages. */
export default function Page() { redirect("/marketing/reglages"); }
