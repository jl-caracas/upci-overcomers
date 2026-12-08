# Portal API reference

Unless the path starts with `/api/cron`, the routes below use `/api/chms/`. Successful reads return JSON except where stated. The same-origin portal sends Supabase session cookies. Protected sections require an approved active account, an unlocked portal session, and the permission checked by the route.

## Read endpoints

| GET path | Inputs | Result and access |
|---|---|---|
| `public` | None | Public website fields as `{ key, value }` records. An allowlist limits exposed fields. |
| `login-options`, `defense-accounts` | None | Development demo availability. Production returns demo mode off and an empty account list. |
| `status` | Session cookie | Name, roles, permissions, unlock state, and PIN requirements. |
| `directory`, `announcements` | Optional directory filters and page | Member directory and announcements according to permissions. |
| `calendar` | `month` 1–12, `year` 2000–2099 | Calendar data in Manila time. Requires member-directory access. |
| `giving`, `reservations` | Optional paging where supported | Member giving and applicable booking records. The API applies role and ownership filters. |
| `finance` | Optional `view=analytics`, `page`, report filters | Finance records or verified giving analytics. Requires Finance Admin and the relevant permission. |
| `receipt` | `id` of the contribution | A temporary Storage redirect for an authorized giver or Finance reviewer. |
| `members`, `site`, `security` | Optional section filters | Administrative data. Each section checks its own permissions. |
| `notifications`, `push-settings` | Session cookie | The member’s inbox or public device-enrollment key. |

## Write endpoints

Send form fields from the same origin. A successful form action generally returns `{ ok: true }`. Record IDs are UUIDs. Giving amounts are decimal peso values converted to integer centavos on the server.

| POST path | Required inputs and result |
|---|---|
| `register`, `password-sign-in` | `email` and `password`. Registration returns account approval status. Sign-in establishes a session for an eligible account. |
| `send-code`, `verify-code`, `unlock`, `sign-out` | Email and code for email sign-in, or `pin` for portal unlock. Sign-out clears the session. |
| `request-reservation` | `title`, `purpose`, `starts_at`, `ends_at`. A booking starts pending. |
| `review-reservation` | `id`, `status`, optional `decision_note`. Approval checks the authorized role and overlapping approved bookings. |
| `record-giving` | Unique `request_id`, `method`, `given_on`, applicable `member`, and repeated `type` and `amount` fields. Enter 1–20 allocations. The database records them as a unit. |
| `upload-receipt`, `review-receipt` | Contribution ID plus a PNG, JPEG, or WebP upload for the giver. Finance submits a verified or rejected decision. A rejection needs a reason. |
| `submit-announcement`, `review-announcement` | Title, message, and optional event date, or an authorized review decision. |
| `save-member`, `link-account`, `change-role`, `save-site` | Role-specific administration forms. Each server action validates its own fields. |
| `backup?kind=database`, `backup?kind=files` | Unlocked Super Admin in a standard Supabase Auth session. Returns a database dump or a separate file archive. SQL export also requires a configured PostgreSQL client and backup connection. |

`GET /api/cron/notifications` requires the server’s configured bearer secret. It queues daily notifications and attempts Web Push delivery. See [deployment setup](../README.md#scheduled-notifications).

## Errors

| Status | Meaning |
|---|---|
| `400` | Input failed validation. |
| `401` | Sign-in or a valid session is required. |
| `403` | The current account or request origin lacks access. |
| `404` | The record, feature, or resource is unavailable. |
| `409` | A conflict prevented the change. Refresh the record before retrying. |
| `423` | Use the portal PIN to unlock the session. |
| `429` | Too many attempts. Wait as directed by the message. |
| `503` | An integration or server operation is temporarily unavailable. |

Portal errors include an `error` message and may include a machine-readable `code`. Protected responses use `Cache-Control: private, no-store`. See the [route handler](../app/api/chms/%5Boperation%5D/route.ts), [read operations](../lib/portal-data.ts), and [write operations](../lib/portal-action.ts) for complete field definitions and authorization checks.
