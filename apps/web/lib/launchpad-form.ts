/** Launch form defaults, kept free of app imports so they can be unit tested directly. */

export type LaunchForm = {
  name: string;
  symbol: string;
  description: string;
  twitter: string;
  telegram: string;
  initialBuySol: string;
};

/** A short ticker suggestion from the design title, e.g. "Smart Water Bottle" -> "SWB". */
export function suggestTicker(title: string): string {
  const words = title.toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const meaningful = words.filter((word) => !/^(A|AN|THE|AND|WITH|FOR|OF|1L|\d+)$/.test(word));
  const source = meaningful.length ? meaningful : words;
  const initials = source.map((word) => word[0]).join("");
  const ticker = initials.length >= 3 ? initials : (source[0] || "COIN").slice(0, 6);
  return ticker.slice(0, 6) || "COIN";
}

/** pump.fun allows 32 bytes, not 32 characters: "—" or an accented letter uses 2 to 4 of them. */
export const COIN_NAME_MAX_BYTES = 32;

export function coinNameBytes(name: string): number {
  return new TextEncoder().encode(name).length;
}

/** Cuts a name to pump.fun's limit without splitting a character. */
export function limitCoinName(name: string): string {
  let result = "";
  for (const character of name) {
    if (coinNameBytes(result + character) > COIN_NAME_MAX_BYTES) break;
    result += character;
  }
  return result;
}

/** A coin name that fits, from the design title: plain punctuation, whole words. */
export function suggestCoinName(title: string): string {
  const plain = title
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  const cut = limitCoinName(plain);
  if (cut === plain) return plain;
  const wholeWords = plain[cut.length] === " " || !cut.includes(" ") ? cut : cut.slice(0, cut.lastIndexOf(" "));
  // A cut can leave "Handheld with" or "Whiteboard - a", so drop the dangling words too.
  return wholeWords.replace(/(?:[\s\-:,;|&(+]+(?:a|an|the|and|or|with|for|of|to|in|on|by|from|that|using)?)+$/i, "") || cut.trim();
}

/** The coin's website is always its Bluebuild pitch deck, so it isn't part of the form. */
export function defaultLaunchForm(title: string, description: string): LaunchForm {
  return {
    name: suggestCoinName(title),
    symbol: suggestTicker(title),
    description: description.trim().slice(0, 500),
    twitter: "",
    telegram: "",
    initialBuySol: "0",
  };
}
