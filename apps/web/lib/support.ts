/** Support form and admin inbox (see apps/api/bluebuild_support.py). */
import { request } from "./design-sharing";
import type { SupportCategory } from "./support-categories";

export type SupportMessage = {
  id: string;
  category: SupportCategory;
  message: string;
  contact: string;
  link: string;
  owner_user_id: string | null;
  status: "open" | "done";
  created_at: string;
};

export const needsContact = (category: string) => category === "privacy" || category === "copyright";

export function sendSupportMessage(
  body: { category: SupportCategory; message: string; contact: string; link: string; website: string },
  token: string | null,
) {
  return request<{ sent: boolean }>("/bluebuild/support", { method: "POST", body: JSON.stringify(body) }, token);
}

export function fetchSupportInbox(token: string | null) {
  return request<{ items: SupportMessage[] }>("/bluebuild/support", {}, token);
}

export function setSupportStatus(id: string, status: SupportMessage["status"], token: string | null) {
  return request(`/bluebuild/support/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }, token);
}
