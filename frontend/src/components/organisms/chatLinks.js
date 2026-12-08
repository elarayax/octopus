export function* linkOccurrences(text) {
  for (const match of text?.matchAll(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) ?? []) {
    const address = match[0].replace(/[.,!?;:)\]]+$/, '');
    try {
      const url = new URL(/^www\./i.test(address) ? `https://${address}` : address);
      if (url.protocol === 'https:' || url.protocol === 'http:') yield { address, index: match.index, url };
    } catch {
      // El texto puede contener direcciones incompletas.
    }
  }
}

export function linksInText(text) {
  const links = new Map();
  for (const { url } of linkOccurrences(text)) links.set(url.href, url);
  return [...links.values()];
}
