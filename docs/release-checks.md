# Release checks, 19 December 2026

## Dependency audit

The audits include development dependencies. Both dependency trees now pass the critical severity threshold.

| Package tree | Initial findings | Current findings | Critical | High |
| --- | ---: | ---: | ---: | ---: |
| Frontend | 65 | 54 | 0 | 31 |
| Backend | 67 | 55 | 0 | 13 |

Vitest 4.1.12 replaces Vitest 3 and removes the affected tinypool dependency. Mongoose 9.13.6 uses MongoDB driver 7.9.1. Use Node 20.19 or newer with a version supported by Vite and MongoDB. The release checks keep the critical audit threshold unchanged.

- The earlier targeted updates covered Capacitor core and native platforms, Vite, Axios, DOMPurify, React Router, Joi, compression, proxy-addr, cross-spawn and websocket-driver. Check native Android and iOS builds separately.
- Remaining high findings include ExcelJS, Firebase and Lighthouse CI dependency trees. Review each dependency path before changing majors.
- Mongoose pre-validation and pre-save hooks now return normally or throw. Category reassignment and courier delivery updates opt into server-defined aggregation pipelines individually. Existing uses of the deprecated new option and validateSync still need cleanup before Mongoose 10.

## Database regression checks

Run against an isolated local MongoDB replica set. These tests drop their own databases. Never supply a shared database. The model suite uses MODEL_TEST_MONGO_URI with a database named hdmarket_model_test_hooks and checks password hashing, listing identifiers and bundle validation. The transaction suites use separate ORDER_TEST_MONGO_URI, ORDER_PROCESS_MONGO_URI, REFUND_TEST_MONGO_URI, LISTING_TEST_MONGO_URI, SHOPPING_TEST_MONGO_URI and INSTALLMENT_TEST_MONGO_URI values. The order process suite expects mongodb://127.0.0.1:28764/hdmarket_order_process_test.

## Local verification

- After the Mongoose and Vitest upgrades, all 355 frontend tests and 686 existing backend tests passed, including the 170 cases that require a disposable replica set. Two new model regression tests also passed against MongoDB 8.0.12.
- The first backend run failed three private attachment assertions on Windows. The tests now use platform paths. The full rerun passed 516 tests with 170 skipped. After the final Joi and compression patches, 70 backend checks passed again.
- All 355 frontend unit tests passed. The initial browser run failed 29 of 62 cases. Failures included fixtures with the wrong product route parameter, obsolete step labels, payment tests skipping delivery and review, rejected HTTP payment fixtures and waits for external resources. All 62 scenarios subsequently passed across reruns in Chrome. Payment redirects use an intercepted HTTPS test host.
- Production builds emitted warnings about ignored module directives and large vendor assets. The HEIC bundle exceeded 2 MB before gzip. Check the mobile upload experience separately before changing chunk boundaries.

## Deployment observations

- The storefront initially served an older entry asset and a worker versioned 1.0.0. A subsequent check on the canonical homepage verified commits eda7d48 and 28f52c0 on both fresh and returning visits. The second document came through the service worker with the same commit in its URL.
- The backend health endpoint responded successfully without a revision. Check the backend host's deployment logs before assuming it serves the same commit.
- GitHub Actions for eda7d48 stopped at the backend critical audit and frontend lint. The product card image size declaration now covers all layouts and frontend lint passed locally. The subsequent dependency migration cleared the critical findings.
- After the last package updates, the Chrome run passed 59 cases immediately, two after a retry and failed video muting. The synthetic clip generator now measures duration from the recorder start event and draws a moving test pattern. All three video tests passed on three consecutive runs.

## Verify the deployed build

Run from the frontend directory with Playwright Chromium installed or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH pointing to Chrome.

```sh
node scripts/verify-release.mjs https://www.hdmarket.store/ "$(git rev-parse HEAD)"
```

The checker visits the storefront twice in the same browser profile. It prints the entry asset, revision, worker URL and whether the worker served the document. A missing or mismatched revision fails the check. Confirm the second visit is worker-controlled when PWA support is enabled. Compare the API health response at /api/health with the backend deployment SHA. The API reports null if its host supplies no revision.

The storefront reads the hosting provider commit or Git HEAD at build time. VITE_APP_BUILD_ID can override the worker version. Use a unique value per build if configured. The public HTML previously advertised a five-minute shared cache lifetime. Allow for CDN propagation when comparing revisions.
