# Backend Test Plan

## Scope and test command

This plan describes the behavior implemented in this checkout of the backend. The project uses Node.js (`>=22`) and the built-in `node:test` runner; `npm test` runs `node --test` from the repository root. There is no Python/pytest test stack.

Keep tests deterministic and independent of production data and credentials. Use the existing style of mounting routers in an Express app on an ephemeral localhost port. Stub Mongoose model methods, provider HTTP calls, Firebase verification, CAPTCHA verification, and email delivery as needed. Do not make live provider, mail, Firebase, or production-database calls from the test suite.

## Current behavior and existing coverage

| Area | Implemented behavior | Existing tests and gaps |
|---|---|---|
| `GET /api/routes/search` | Requires a trimmed, non-empty `query` of at most 100 characters. `page` defaults to 1 and `limit` to 10; both must be positive safe-integer strings and `limit` cannot exceed 50. Searches route name, crag, or area using an escaped, case-insensitive literal query, only among routes with videos. Returns pagination metadata and route rows without `videos`. | `routes/routes.test.js` covers literal regex characters, trimming, page/limit behavior, duplicate query parameters, too-long queries, and invalid page/limit values. Add response-shape, default pagination, empty-result, and database-error cases. |
| `GET /api/routes/:id` | Rejects an invalid Mongo ObjectId with 400; returns 404 for a valid ID with no route; otherwise returns the route including videos. Lookup failures return a generic 500 response. | `routes/routes.test.js` covers invalid ID, missing route, success, and sanitized lookup failure. |
| `GET /api/routes` | Returns routes for which `videos.0` exists and excludes the `videos` field from results. A query failure returns 500 with the caught error message. | No test currently covers this mounted endpoint. |
| `POST /api/contact` | Allows at most 2 requests per IP per 30-minute window. Requires a trimmed, non-empty name (maximum 25 characters), comments (maximum 500), and CAPTCHA token; an email is optional but must be valid when supplied. Inputs are escaped and email is normalized. Verifies reCAPTCHA, then sends a Gmail message; CAPTCHA rejection returns 400, verification or mail errors return 500, and success returns a confirmation message. | No test currently covers this mounted endpoint. |
| `GET /api/auth/me` | Requires a Bearer ID token. Missing/invalid tokens return 401; Firebase/configuration unavailability returns 503. Success returns only `uid`, `email` (or `null`), and boolean `emailVerified`. | `routes/auth.test.js` covers missing and invalid tokens, identity-field filtering, Firebase unavailability, and missing Firebase configuration. |

These are the API routes mounted by `routes/server.js`. The aggregation router is present in `routes/aggregate.js` but its `app.use` line is commented out, so it is **not a current HTTP API**. There is no user route-submission endpoint in this checkout. Do not write API tests or describe either as implemented behavior unless the application later adds and mounts it.

## Prioritized test work

### P0 — Cover mounted endpoints

1. Add list-route tests to `routes/routes.test.js`: return only the mocked routes from `Route.find({ 'videos.0': { $exists: true } })`, verify `.select('-videos')` is applied, verify an empty result is an empty JSON array, and verify a rejected query returns status 500 with the current error response.
2. Add `routes/contact.test.js`, mounting the router with `express.json()` and using controlled stubs. Cover required-field and length/email validation; CAPTCHA rejection without sending mail; successful CAPTCHA plus one `sendMail` call with the expected recipient, subject, and sanitized message; CAPTCHA request failure; email-send failure; and the per-IP rate limit. Keep limiter tests isolated by using distinct test IPs or a fresh module instance rather than sharing its in-memory counter with unrelated tests.
3. Keep the existing route-search/details and auth tests as the regression baseline. If adding cases to `auth.test.js`, restore every stubbed `firebaseAdmin.verifyIdToken` value after each test and restore environment variables in `finally` blocks.

Suggested first batch: items 1 and 2, starting with the list endpoint and contact validation/CAPTCHA-success cases. Run the focused suite with:

```sh
node --test routes/routes.test.js routes/auth.test.js routes/contact.test.js
```

Run the complete current suite with `npm test`.

### P1 — Provider adapters and aggregation job

Test `services/youtubeService.js` and `services/vimeoService.js` with `node:test` mocks of `axios.get`; set relevant environment variables before loading a service module. Assert request URL/options and the mapped video fields. Cover provider errors returning `[]`, and Vimeo's missing-picture fallback to an empty thumbnail. No test should contact YouTube or Vimeo.

Test the exported `jobs/aggregateVideos.js` function with controlled `Route` methods and stubbed provider services. Cover empty batches; offset/limit query chaining; the search query (`name` plus YDS); URL-based deduplication; matching rules for unique versus ambiguous name-and-grade routes; filtering a date-like title/description that also mentions the YDS grade; writes for matched and unmatched videos; YouTube failure propagation; and Vimeo failure being treated as an empty provider result. Use `node:test` mocked timers for the job's waits so tests do not sleep in real time. Test the job function, not its direct-execution database/bootstrap path.

### P2 — Database and file-loading scripts

`scripts/loadRoutes.js` currently runs `loadRoutes()` as soon as it is required and calls `Route.deleteMany()` before loading its JSON files. Never import or execute it with a normal developer or production `MONGO_URI`. Until the loader has a safe callable/test seam, test it only with database and filesystem dependencies stubbed before module loading. If isolated integration coverage is later needed, use an explicitly provisioned disposable test database and temporary fixture directory, assert cleanup is confined to that database, and never rely on production route data.

`jobs/aggregateVideos.js` also connects to MongoDB and exits the process when run directly; its `require.main === module` guard keeps those side effects out of ordinary imports. Keep tests focused on its exported function and mocked dependencies. Avoid importing `routes/server.js` in tests: it connects to MongoDB and starts listening as a startup side effect. Mount individual routers in the test app instead.

## Future work boundary

The aggregation HTTP router and user route submission are not mounted/implemented API behavior here. If either is added later, add its tests as part of that implementation and verify the actual wiring before documenting it as an endpoint. CI execution and any live-database integration suite are separate follow-ups; this plan makes no claim about current CI configuration or status.
