export function usernameAuthEmail(username: string) {
  return `${username.trim().toLowerCase()}@customers.k-net.invalid`;
}

export function staffAuthEmail(username: string) {
  return `${username.trim().toLowerCase()}@staff.k-net.invalid`;
}
