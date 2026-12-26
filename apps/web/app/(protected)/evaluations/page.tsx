import { requireUser } from "@/lib/session";
import { notFound } from "next/navigation";
import { EvaluationDashboard } from "@/components/evaluation-dashboard";
export default async function Page() {
  const user = await requireUser();
  if (user.role !== "ADMIN") notFound();
  return <EvaluationDashboard />;
}
