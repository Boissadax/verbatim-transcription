const PASSWORD_KEY = "verbatim.password";

export const LOCKED_EVENT = "verbatim:locked";

export function getPassword(): string {
  try {
    return localStorage.getItem(PASSWORD_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setPassword(value: string) {
  try {
    if (value) localStorage.setItem(PASSWORD_KEY, value);
    else localStorage.removeItem(PASSWORD_KEY);
  } catch {
    // Stockage indisponible (navigation privée) : le code sera redemandé.
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Appelle une route de l'application en joignant le code d'accès. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const password = getPassword();
  if (password) headers.set("x-app-password", password);
  if (init.body) headers.set("content-type", "application/json");

  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event(LOCKED_EVENT));
    throw new ApiError(response.status, data?.error || `Erreur ${response.status}`);
  }
  return data as T;
}
