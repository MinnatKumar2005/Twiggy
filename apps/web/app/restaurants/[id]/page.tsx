import { notFound } from "next/navigation";
import { RestaurantDetail } from "@/components/twiggy";
import { db } from "@twiggy/database";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!(await db.restaurant.findFirst({ where: { id, active: true } })))
    notFound();
  return <RestaurantDetail id={id} />;
}
