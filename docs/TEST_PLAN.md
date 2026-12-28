# Backend Test Plan

## Scope and test command

The backend uses Node.js (`>=22`) and the built-in `node:test` runner. `npm test` runs `node --test` from the repository root. Tests use controlled model and provider doubles; they do not call production databases, Firebase, CAPTCHA, YouTube, Vimeo, or mail services.

Run all tests with:

```sh
npm test
```

Run the API, job, provider, and loader tests directly with:

```sh
node --test routes/routes.test.js routes/contact.test.js routes/auth.test.js jobs/aggregateVideos.test.js services/providerServices.test.js scripts/loadRoutes.test.js
```

## Implemented behavior and current coverage

| Area | Implemented behavior | Tests |
|---|---|---|
| `GET /api/routes/search` | Requires a trimmed, non-empty `query` of at most 100 characters. `page` defaults to 1 and `limit` to 10; both must be positive safe-integer strings and `limit` cannot exceed 50. Searches route name, crag, or area using an escaped, case-insensitive literal query, only among routes with videos. Returns pagination metadata and route rows without `videos`. | `routes/routes.test.js` covers defaults and response shape, custom pagination, empty results, database errors, duplicate/empty/long queries, regex metacharacters, and invalid page/limit values. |
| `GET /api/routes/:id` | Rejects an invalid Mongo ObjectId with 400; returns 404 for a valid ID with no route; otherwise returns the route including videos. Lookup failures return a generic 500 response. | `routes/routes.test.js` covers invalid ID, missing route, success, and sanitized lookup failure. |
| `GET /api/routes` | Returns routes for which `videos.0` exists and excludes the `videos` field. A query failure returns 500 with the caught error message. | `routes/routes.test.js` covers the filter and projection, empty results, and query failure. |
| `POST /api/contact` | Allows at most 2 requests per IP per 30-minute window. Requires a trimmed, non-empty name (maximum 25 characters), comments (maximum 500), and CAPTCHA token; email is optional but must be valid when supplied. Inputs are escaped and email is normalized. Verifies reCAPTCHA, then sends a Gmail message. | `routes/contact.test.js` covers required fields and validation limits, CAPTCHA rejection/unavailability, successful verification and escaped/normalized mail content, omitted email, email failure, and rate limiting. CAPTCHA and mail dependencies are stubbed. |
| `GET /api/auth/me` | Requires a Bearer ID token. Missing/invalid tokens return 401; Firebase/configuration unavailability returns 503. Success returns only `uid`, `email` (or `null`), and boolean `emailVerified`. | `routes/auth.test.js` covers missing/invalid tokens, identity-field filtering, missing claims, Firebase unavailability, and missing Firebase configuration. Token-verification stubs are restored after each test. |
| YouTube and Vimeo services | Map provider responses to the backend video shape and return an empty array when the provider request fails. Vimeo uses an empty thumbnail when pictures are unavailable. | `services/providerServices.test.js` stubs `axios.get` and checks request options, response mapping, fallbacks, and failures. No live provider requests are made. |
| Video aggregation job | Loads a route batch, searches both providers, deduplicates by URL, filters matches, and updates route videos. YouTube errors stop the job; Vimeo errors are treated as no Vimeo results. | `jobs/aggregateVideos.test.js` uses mocked models/services and fast-forwarded waits to cover batch options, query construction, unique/ambiguous matching, date filtering, deduplication, empty writes, and provider error handling. |
| Route data loader | Connects to MongoDB, clears existing routes, reads JSON data, and inserts mapped route documents when run. | `scripts/loadRoutes.test.js` runs the loader source with stubbed database, filesystem, process, and logging dependencies. It verifies mapping without contacting MongoDB or modifying real files/data. |

These are the API routes mounted by `routes/server.js`. The aggregation router is present in `routes/aggregate.js` but its `app.use` line is commented out, so it is **not a current HTTP API**. There is no user route-submission endpoint in this checkout. Neither is represented as a current endpoint in this test suite.

## Isolation and future coverage

Do not run `scripts/loadRoutes.js` with a developer or production `MONGO_URI`: it invokes itself on import and calls `Route.deleteMany()`. Its tests execute the source in a VM with fake dependencies. Likewise, importing `routes/server.js` connects to MongoDB and starts listening; tests mount individual routers on ephemeral localhost servers instead. The aggregation job's direct-execution database/bootstrap path is not invoked by its tests.

The aggregation HTTP route and user route submission should gain API tests only if they are implemented and mounted later. Real-database integration coverage and CI execution are separate future work; the current tests intentionally use no live services or databases.
