const apiBaseUrl = import.meta.env.VITE_API_URL;

if (!apiBaseUrl) {
  throw new Error('VITE_API_URL must be configured');
}

export function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const baseUrl = apiBaseUrl.endsWith('/') ? apiBaseUrl : `${apiBaseUrl}/`;
  const relativePath = path.replace(/^\/+/, '');

  return fetch(new URL(relativePath, baseUrl), {
    ...init,
    credentials: 'include',
  });
}
