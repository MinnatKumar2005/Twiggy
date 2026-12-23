import { Admin } from "@/components/twiggy";
import { requireUser } from "@/lib/session";
import { notFound } from "next/navigation";
export default async function Page() {
  const user = await requireUser();
  if (user.role !== "ADMIN") notFound();
  return <Admin />;
}
