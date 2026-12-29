import { redirect } from "next/navigation";

/** Ancienne adresse des paramètres : tout est dans « Mon compte ». */
export default function Page() { redirect("/cockpit/compte"); }
