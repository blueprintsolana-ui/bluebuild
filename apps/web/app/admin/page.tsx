import type { Metadata } from "next";

import AdminPanel from "../../components/admin-panel";

export const metadata: Metadata = { title: "Admin | Bluebuild", robots: { index: false } };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  return <AdminPanel initialTab={(await searchParams).tab === "funding" ? "funding" : "support"} />;
}
