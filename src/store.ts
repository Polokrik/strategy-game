/** Stockage local tolérant : en navigation privée ou sans quota, le jeu tourne, il perd juste la mémoire. */
export function store(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
