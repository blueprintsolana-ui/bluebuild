import type { Metadata } from "next";

import SupportForm from "../../components/support-form";
import { supportCategories } from "../../lib/support-categories";

export const metadata: Metadata = {
  title: "Support | Bluebuild",
  description: "Ask a question, report a problem or make a privacy or copyright request.",
};

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const { topic } = await searchParams;
  return <SupportForm topic={supportCategories.find((category) => category.id === topic)?.id} />;
}
