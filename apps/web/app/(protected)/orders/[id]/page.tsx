import { Orders } from "@/components/orders-experience";
import { requireUser } from "@/lib/session";
import { orderSnapshot, ApiError } from "@twiggy/server";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  try {
    await orderSnapshot(user.id, id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  return <Orders orderId={id} />;
}
