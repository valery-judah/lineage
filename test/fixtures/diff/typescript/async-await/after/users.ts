export async function loadUser(id: string) {
  try {
    const response = await fetch(`/api/users/${id}`);
    const data = await response.json();
    return normalize(data);
  } catch (error) {
    console.error(error);
    return null;
  }
}
