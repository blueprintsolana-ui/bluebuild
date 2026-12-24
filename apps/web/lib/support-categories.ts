/** Topics on the support form; keep in step with apps/api/bluebuild_support.py. */
export const supportCategories = [
  { id: "help", label: "Help with my account or a design" },
  { id: "coin", label: "Coins and wallets" },
  { id: "bug", label: "Something is broken" },
  { id: "privacy", label: "Privacy or deleting my data" },
  { id: "copyright", label: "Copyright" },
  { id: "safety", label: "Unsafe or abusive content" },
  { id: "security", label: "Security problem" },
  { id: "other", label: "Something else" },
] as const;

export type SupportCategory = (typeof supportCategories)[number]["id"];
