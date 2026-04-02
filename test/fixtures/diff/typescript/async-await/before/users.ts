export function loadUser(id: string) {
  return fetch(`/api/users/${id}`)
    .then((response) => response.json())
    .then((data) => normalize(data))
    .catch((error) => {
      console.error(error);
      return null;
    });
}
