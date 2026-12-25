import "server-only";
import { headers } from "next/headers";

/** L'adresse publique de l'application, sans barre à la fin : NEXT_PUBLIC_APP_URL, sinon celle de la page ouverte. */
export async function appUrl(): Promise<string> {
  const set = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, ""); if (set) return set;
  const h = await headers(), host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto")?.split(",")[0].trim() || (/^(localhost|127\.)/.test(host) ? "http" : "https")}://${host}`;
}
