export interface Profile {
  id: string;
  displayName: string;
}

export async function fetchProfile(id: string): Promise<Profile> {
  const response = await fetch(`/api/profiles/${encodeURIComponent(id)}`);
  const body = await response.json();
  return { id: body.id, displayName: body.display_name };
}
