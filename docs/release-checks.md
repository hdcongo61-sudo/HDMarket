# Release checks, 19 December 2026

## Dependency audit

The counts include development dependencies. Both lockfiles still fail the critical audit threshold in CI.

| Package tree | Before | After | Remaining critical | Remaining high |
| --- | ---: | ---: | ---: | ---: |
| Frontend | 65 | 57 | 2 | 31 |
| Backend | 67 | 61 | 4 | 14 |

Updated Capacitor core and native platforms together, Vite, Axios, DOMPurify, React Router, Mongoose, Joi, compression, proxy-addr, cross-spawn and websocket-driver within the existing dependency ranges. The broader automatic fix proposed a BullMQ downgrade and the registry intermittently reset requests. The committed lockfiles use targeted updates.

- Both audit trees still flag Vitest and tinypool. Test the runner upgrade with the CI Node version and Vite configuration before changing majors.
- The backend also flags MongoDB and Mongoose. Verify the driver and ODM upgrade together against a disposable replica set, including order transactions, payment callbacks and guest cart merges.
- Remaining high findings include ExcelJS, Firebase and Lighthouse CI dependency trees. Keep native Android and iOS smoke tests in the release plan after syncing Capacitor.

## Local verification

- The first backend run failed three private attachment assertions on Windows. The tests now use platform paths. The full rerun passed 516 tests with 170 skipped. After the final Joi and compression patches, 70 backend checks passed again.
- All 355 frontend unit tests passed. The initial browser run failed 29 of 62 cases. Failures included fixtures with the wrong product route parameter, obsolete step labels, payment tests skipping delivery and review, rejected HTTP payment fixtures and waits for external resources. All 62 scenarios subsequently passed across reruns in Chrome. Payment redirects use an intercepted HTTPS test host.
- Production builds emitted warnings about ignored module directives and large vendor assets. The HEIC bundle exceeded 2 MB before gzip. Check the mobile upload experience separately before changing chunk boundaries.

## Verify the deployed build

Run from the frontend directory with Playwright Chromium installed or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH pointing to Chrome.

```sh
node scripts/verify-release.mjs https://www.hdmarket.store/ "$(git rev-parse HEAD)"
```

The checker visits the storefront twice in the same browser profile. It prints the entry asset, revision, worker URL and whether the worker served the document. A missing or mismatched revision fails the check. Confirm the second visit is worker-controlled when PWA support is enabled. Compare the API health response at /api/health with the backend deployment SHA. The API reports null if its host supplies no revision.

The storefront reads the hosting provider commit or Git HEAD at build time. VITE_APP_BUILD_ID can override the worker version. Use a unique value per build if configured. The public HTML previously advertised a five-minute shared cache lifetime. Allow for CDN propagation when comparing revisions.
