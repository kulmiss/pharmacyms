import { login, PHONES } from "../api/helpers";

/** All demo workers log in one time before the tests. Tests that run side by side then use the same logins. */
export default async function beforeAll() {
  for (const phone of Object.values(PHONES)) await login(phone);
}
