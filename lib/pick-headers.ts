/** The named headers that are set, for proxies that forward an allowlist. */
export function pickHeaders(from: Headers, names: string[]): Headers {
  const picked = new Headers();
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) picked.set(name, value);
  }
  return picked;
}
