// Types of the API answers that the tests read. They come from the route files, so they stay right
// when an answer changes. Use them for the rows of a list, for example: roles.find((r: Role) => ...).
import type { ApiData } from "@/lib/api-types";
import type { GET as AlertsGet } from "@/app/api/v1/alerts/route";
import type { GET as OnlineGet } from "@/app/api/v1/sessions/online/route";
import type { GET as RolesGet } from "@/app/api/v1/roles/route";
import type { GET as UsersGet } from "@/app/api/v1/users/route";

export type Alert = Extract<ApiData<typeof AlertsGet>, { alerts: unknown }>["alerts"][number];
export type Role = ApiData<typeof RolesGet>["roles"][number];
export type User = ApiData<typeof UsersGet>["users"][number];
export type Session = ApiData<typeof OnlineGet>["sessions"][number];
