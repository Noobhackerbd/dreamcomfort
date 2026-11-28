import { redirect } from "next/navigation";
import { getAdminIdentity } from "@/lib/admin-auth";
import { AccountForm } from "./AccountForm";

export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: { first?: string } }) {
  const me = await getAdminIdentity();
  if (!me) redirect("/admin/login");
  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">আমার অ্যাকাউন্ট</h1>
      <p className="text-sm dc-muted mb-5">{me.name} · {me.email} · {me.role === "owner" ? "মালিক" : "ম্যানেজার"}</p>
      <AccountForm first={me.mustChangePassword || searchParams.first === "1"} />
    </div>
  );
}
