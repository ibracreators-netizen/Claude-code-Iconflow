import { redirect } from "next/navigation";

/** Ancienne adresse de « Mon profil » : tout est dans Réglages. */
export default function Page() { redirect("/marketing/reglages/compte"); }
