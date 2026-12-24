import { redirect } from "next/navigation";

export default function FundingPage() {
  redirect("/admin?tab=funding");
}
