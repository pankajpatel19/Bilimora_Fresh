# Authentication and Authorization

This document describes the Phase 3 authentication implementation. Browser
authentication uses HTTP-only cookies; do not put access, refresh, or reset
tokens in `localStorage` or `sessionStorage`.

## Endpoints

| Method | Endpoint                | Purpose                                                          | Access                            |
| ------ | ----------------------- | ---------------------------------------------------------------- | --------------------------------- |
| GET    | `/auth/csrf`            | Issue a CSRF cookie and return its value for the request header  | Public                            |
| POST   | `/auth/register`        | Register a customer; role is always `CUSTOMER`                   | Public, CSRF, rate-limited        |
| POST   | `/auth/login`           | Verify email/password and establish a session                    | Public, CSRF, rate-limited        |
| POST   | `/auth/refresh`         | Rotate refresh token and issue a new access token                | Public, CSRF                      |
| POST   | `/auth/logout`          | Revoke the current session and clear cookies                     | Public, CSRF                      |
| GET    | `/auth/me`              | Return the authenticated user's safe profile                     | Authenticated                     |
| POST   | `/auth/forgot-password` | Request a reset link; response does not reveal account existence | Public, CSRF, rate-limited        |
| POST   | `/auth/reset-password`  | Consume a one-time reset token and revoke all sessions           | Public, CSRF, rate-limited        |
| PATCH  | `/auth/change-password` | Verify current password, change it, and revoke all sessions      | Authenticated, CSRF, rate-limited |

Swagger UI is available at `/docs`. It documents request shapes, cookie
authentication, CSRF headers, and response/error behavior without embedding
real credentials or tokens.

## Customer profile and addresses

`GET /auth/me` remains the authenticated current-profile endpoint. The Users
API currently supports changing only the profile name through
`PATCH /users/me`; email, phone, role, and account status are not editable
through this endpoint.

| Method | Endpoint                          | Purpose                                |
| ------ | --------------------------------- | -------------------------------------- |
| PATCH  | `/users/me`                       | Update the authenticated user's name   |
| GET    | `/users/me/addresses`             | List the authenticated user's addresses |
| POST   | `/users/me/addresses`             | Add an address                          |
| GET    | `/users/me/addresses/:addressId`  | Retrieve an owned address               |
| PATCH  | `/users/me/addresses/:addressId`  | Update an owned address                 |
| DELETE | `/users/me/addresses/:addressId`  | Delete an owned address                 |

These routes require authentication. Write requests also require the CSRF
cookie/header pair and an allowed `Origin`. The server derives ownership from
the authenticated user; clients cannot choose the `userId`. An address that
does not exist or belongs to another customer returns `404`. Recipient phone
numbers are normalized before storage.

## Cookie and CSRF behavior

`/auth/login` sets short-lived `access_token` and long-lived `refresh_token`
cookies. Both are `HttpOnly`, `SameSite` configurable, path `/`, and `Secure`
in production. In production they use the `__Host-` cookie prefix and no
`Domain` attribute. Refresh rotation stores only SHA-256 hashes of opaque
random refresh tokens. Reusing an already-consumed token revokes its session.

Call `GET /auth/csrf` before browser write requests. It sets an HTTP-only
`csrf_token` cookie and returns the token in the response body. Send that value
as `X-CSRF-Token` on every `POST`, `PATCH`, `PUT`, or `DELETE` request. The
backend also requires an exact allowed `Origin` on state-changing requests.
Safe `GET`, `HEAD`, and `OPTIONS` requests do not change state.

Choose `AUTH_COOKIE_SAME_SITE` based on the actual frontend/API deployment
relationship. `none` requires `AUTH_COOKIE_SECURE=true`; production always
requires secure cookies and HTTPS. CORS allows only explicit origins in
`CORS_ORIGINS`, with credentialed requests enabled. CORS alone is not the CSRF
defense.

## Password, sessions, and recovery

- Passwords are hashed with Argon2id and never returned or logged.
- Registration normalizes email and supported phone numbers, confirms the
  password, and lets the database unique constraints handle concurrent
  duplicate registrations. Public registration rejects extra fields such as
  `role`.
- Login returns the same generic unauthorized response for an unknown account,
  incorrect password, or inactive account.
- Access JWTs are short-lived and checked against a live server-side session.
  Revoking a session therefore also invalidates its access token immediately.
- Refresh tokens and reset tokens are random, single-use/rotated where
  applicable, and stored only as SHA-256 hashes with expirations.
- Forgot-password always returns a generic acceptance message. The raw reset
  token is sent only through SMTP; the link carries it in the URL fragment so
  it is not included in the HTTP request to the storefront server. The
  storefront should read it from the fragment, remove it from browser history,
  and submit it in the reset request body. SMTP dispatch is asynchronous so
  its network timing is not reflected in the HTTP response; both known and
  unknown accounts also observe a minimum response duration. Delivery failures
  are logged without token or account details, and a customer can request a
  new reset link.
- Password reset/change atomically updates the password and revokes existing
  sessions. The user must log in again.

## Authorization and administrator provisioning

The global JWT guard denies protected routes by default. `@Public()` marks
public endpoints; `@Roles('ADMIN')` marks administrator-only handlers. The
role guard reads the trusted role loaded from the database, never a request
field. Resource ownership checks still belong in the relevant domain service
when customer-specific business endpoints are added.

There is deliberately no public administrator registration or promotion API.
Provision an administrator through the local CLI only after building:

1. Set `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, and `ADMIN_PASSWORD` in the
   private environment of a trusted operator session. Use a unique email and
   phone and a password of at least 12 characters.
2. From `server/`, run `npm run admin:create`.
3. Remove the temporary `ADMIN_*` values from that operator environment.

The CLI creates a new `ADMIN` and does not promote or overwrite an existing
account. Keep environment values private; never include them in logs, source,
or chat.

## Rate limits and deployment configuration

Registration and login allow 5 attempts per minute per client IP; password
recovery allows 3, reset and change-password allow 5. A general limit also
applies to other routes. The current limiter is process-local, suitable for
the initial single-instance deployment. If the API is scaled to multiple
instances, move counters to shared storage before doing so; do not assume
per-process limits aggregate across instances.

Copy `server/.env.example` to `.env`, set a random secret of at least 32
characters for `AUTH_ACCESS_TOKEN_SECRET`, and configure the exact storefront
origin in both `CLIENT_APP_URL` and `CORS_ORIGINS`. Configure SMTP host/from and
optional authentication privately. Production must use HTTPS,
`AUTH_COOKIE_SECURE=true`, and real SMTP credentials. Do not commit `.env`.

The auth tables are introduced by
`server/prisma/migrations/20261221050000_auth_sessions_and_password_reset_tokens`.
Apply it to the local development database with `npx prisma migrate dev` after
reviewing the migration status. Use `npx prisma migrate deploy` for deployment.
