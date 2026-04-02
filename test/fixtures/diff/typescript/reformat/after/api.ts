export interface User {
  id: number;
  name: string;
  email: string;
  roles: string[];
}

export async function fetchUsers(
  baseUrl: string,
  page = 1,
  pageSize = 50,
  includeInactive = false,
): Promise<User[]> {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    includeInactive: String(includeInactive),
  });
  const response = await fetch(`${baseUrl}/users?${params}`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return (await response.json()) as User[];
}

export const isAdmin = (user: User) => user.roles.includes('admin');
