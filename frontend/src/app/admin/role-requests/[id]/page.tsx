import { redirect } from "next/navigation";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/system-administration/role-requests?id=${encodeURIComponent(id)}`);
}
