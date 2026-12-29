import Link from "next/link";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Lien qui a l'allure des boutons de Finance. `external` : nouvel onglet (page d'impression) ou lien mailto:. */
export function ButtonLink({ href, primary, external, className, children, ...rest }: Omit<React.ComponentProps<"a">, "href"> & { href: string; primary?: boolean; external?: boolean }) {
  const cls = cn(buttonVariants({ variant: primary ? "primary" : "outline" }), primary ? BTN : BTN_LIGHT, className);
  return external ? <a href={href} className={cls} {...rest}>{children}</a> : <Link href={href} className={cls} {...rest}>{children}</Link>;
}
