# HDMarket e-commerce improvement roadmap

**Audit date** 19 December 2026 · **Status** In progress · **Next task** 05.1

**Acheter facilement. Vendre rapidement. Commander en confiance.**

The goal is to make shopping and selling reliable on mobile devices in Congo, including affordable Android phones on slow connections. Prioritize successful purchases, clear costs and recoverable work. Build on existing features before adding new ones.

## How to use this file

1. Pick the next unchecked task by ID. Check the current app and existing tests before changing code. Some capabilities already exist locally or in production.
2. Record the baseline, reproduce the problem and agree on the expected behavior. If a feature already meets the criteria, attach evidence and mark it verified.
3. Implement one independently testable change at a time. Mark a task complete only after its checks pass. Record blockers in the progress log.
4. Keep local verification, GitHub publication and live verification separate. Record the commit and the live result after each approved release.
5. Update **Next task** above. Revisit priorities when customer data becomes available.

## Audit baseline

These ratings are qualitative judgments from a code review and limited mobile browsing. They are not measurements of customer behavior, revenue or production availability.

| Area | Score / 10 | Main opportunity |
| --- | ---: | --- |
| Reliability and performance | 5 | Prevent a failed request from looking like an empty marketplace |
| Customer trust | 6 | Explain seller history, delivery and buyer protection |
| Checkout | 6.5 | Make order scope and final costs explicit |
| Seller experience | 6.5 | Save photos and simplify publication |
| Retention | 6.5 | Make reminders useful and account-specific |
| Mobile experience | 7 | Improve small-screen navigation and recovery |
| Product discovery | 7 | Improve relevance, location and search recovery |
| Visual design | 7.5 | Reduce competing actions and repeated content |
| Product details | 7.5 | Show availability, delivery and seller information earlier |
| Marketplace functionality | 8.5 | Connect existing capabilities into complete journeys |

### Evidence and open questions

- A live mobile test returned 503 responses for products, banners, featured sections and Buy for Me capabilities. The page showed “Tous les produits (0)”. The service worker can generate a 503 itself. The cause and frequency remain unknown.
- The reviewed Buy Now handler adds selected products to the cart and opens checkout. Checkout reads the full cart. Confirm the result with a populated test cart.
- Delivery charges can remain unconfirmed until late in the purchase. Check which routes and sellers can return a reliable estimate.
- The listing draft check relies on text fields. The reviewed local draft payload saves form data without the selected photo files. Test recovery after a photo-only start.
- A reported login 401 remains unexplained. Diagnostic references were added. A 401 alone does not establish an authentication defect.
- The last reviewed GitHub checks reported critical dependency audit failures. Recheck current results. No specific dependency or production exposure has been established here.
- The reviewed card code estimates engagement from clicks and views. Verify that every customer-facing sales count and bestseller badge uses completed sales.

## First sprint

Start with 01.1. Keep the first changes small enough to verify separately. The order below reflects customer impact and dependencies, not a delivery estimate.

| Order | Work | Exit check |
| --- | --- | --- |
| 1 | 01 · Catalog reliability | An outage no longer produces a false empty state |
| 2 | 02 · Buy Now | A direct purchase leaves unrelated cart items untouched |
| 3 | 03–04 · Sessions and release checks | Login failures are traceable and release blockers documented |
| 4 | 05–06 · Delivery and mobile checkout | Buyers see the correct order and amount before payment |
| 5 | 07 · Photo recovery | A seller can resume a photo-only draft after reopening the app |

Collect baseline measurements from section 13 as each journey is touched. Avoid logging personal details, tokens, passwords or payment codes.

## P0 · Reliability and purchase correctness

### 01 · Diagnose and recover from catalog failures

Start in `frontend/src/pages/Home.jsx`, `frontend/src/pages/Products.jsx`, `frontend/src/services/api.js` and `frontend/public/sw.js`.

- [ ] **01.1** Reproduce a fresh visit and a returning visit on normal and slow connections. Compare the product request with the service worker enabled and bypassed. Record status, duration, response source and whether a cached catalog exists.
- [x] **01.2** Separate loading, successful empty results, offline data and request failures. Only show a zero count after a successful empty response.
- [x] **01.3** Retry transient catalog reads with bounded backoff. Offer a visible retry action. Preserve previously loaded products for the same country and filters, clearly marked as potentially outdated.
- [x] **01.4** Keep the catalog usable when banners, tags or optional services fail. Prioritize the first product results and measure time until they appear.
- [ ] **01.5** Test a successful empty response, 503, timeout, offline cold start, cached restart and reconnection. Confirm filters survive retry and products are not duplicated.

**Done when** a buyer can distinguish an empty result from an outage and recover without restarting the app.

### 02 · Separate Buy Now from the cart

Start in `frontend/src/pages/ProductDetails.jsx`, `frontend/src/pages/Cart.jsx`, `frontend/src/pages/OrderCheckout.jsx` and the backend order checkout handlers. See [checkout audit](order-checkout-audit.md).

- [x] **02.1** Write a regression test with products A and B already in the cart. Buy C with a selected variant and quantity. Repeat when C is already in the cart with a different quantity.
- [ ] **02.2** (Implemented, pending end-to-end verification) Carry the selected items, variants and quantities through direct checkout, authentication, refresh and payment return. Validate stock, prices and eligibility on the server.
- [ ] **02.3** (Implemented, pending payment verification) Ensure the order, delivery calculation, payment and confirmation use the same selection. Preserve unrelated cart lines on success, cancellation and failure.
- [x] **02.4** Let buyers select cart lines, edit quantities and save items for later. Keep the selected subtotal visible.

**Done when** “Acheter maintenant” orders only the requested selection and “Commander le panier” orders only the chosen cart lines. Verify the actual saved order as well as the screen.

### 03 · Login, sessions and notifications

- [x] **03.1** Correlate a rejected login reference with its private diagnostic stage. Test email, local phone numbers, international numbers, country selection and password recovery with test accounts.
- [ ] **03.2** (Local tests passed, shared-device check pending) Verify guest cart merging, return to the intended page after login, expired sessions and logout on a shared device.
- [ ] **03.3** (Session checks implemented, device verification pending) Test browser and native notification delivery after logout, expiry, switching accounts and offline sign-out. Confirm another valid device still receives the correct notifications.

**Done when** valid sign-ins restore the intended journey, rejected sign-ins preserve account privacy and old sessions receive no new account-specific pushes.

### 04 · Release reliability

See [release checks and remaining risks](release-checks.md) for test results and deployment verification.

- [x] **04.1** Review current frontend and backend dependency audits, browser tests and build logs. Record exact failures and affected packages.
- [x] **04.2** Apply compatible fixes individually and rerun the relevant tests, production build and audits. Document anything still blocked.
- [ ] **04.3** (Storefront 28f52c0 verified on fresh and returning visits, backend revision pending) Verify the deployed revision and fresh versus cached app behavior. Confirm the public site serves the expected changes after a release.

**Done when** release checks pass or outstanding risks are explicitly documented for a release decision. A successful Git push alone does not verify deployment.

## P1 · Make buying and selling easier

### 05 · Show delivery costs earlier

- [ ] **05.1** Use the same delivery calculation on the product page, cart and checkout. Show city, commune, pickup availability, delivery fee and estimated arrival when available.
- [ ] **05.2** Display per-seller shipping and the combined total. Explain free-delivery conditions and recalculate when the address, items or payment choice changes.
- [ ] **05.3** Distinguish unknown fees from free delivery. Show how to confirm missing costs and obtain buyer confirmation before charging a changed total.

**Done when** the same selection and address produce matching totals across all screens. Test free delivery, pickup only, mixed sellers and an unavailable quote.

### 06 · Simplify mobile checkout and payment recovery

See [order process audit](order-process-audit.md), [installment audit](installment-payment-audit.md) and [payment plan](mobile-money-and-visa-card-plan.md).

- [ ] **06.1** Verify Delivery → Review → Payment on small screens. Support saved addresses, city and commune selection, editing quantities and back navigation without losing data.
- [ ] **06.2** Apply promotions before final confirmation. Show products, shipping, discounts, total, amount due now and remaining balance. Reconfirm any change after review.
- [ ] **06.3** Explain Mobile Money, installments and sponsored payments in plain language. Show the final amount on the confirmation button when known.
- [ ] **06.4** Test guest checkout, payment interruption, repeated taps, timeouts and delayed provider responses in a test environment. Restore pending status before offering another payment.

**Done when** a buyer can review the exact charge and recover from an interruption without duplicate orders or payments.

### 07 · Preserve photo-first seller drafts

Start in `frontend/src/components/ProductForm.jsx` and `frontend/src/components/image-studio/`.

- [ ] **07.1** Reproduce taking a photo before entering any text. Close and reopen the form, refresh the browser and restart the app.
- [ ] **07.2** Save photo-only drafts, optimized images, order, cover selection, edits and variant details. Scope storage to the seller and country. Explain storage limits and failed saves.
- [ ] **07.3** Restore drafts without duplicate photos. Clear the correct draft after publication or deliberate deletion. Verify another account cannot access it.

**Done when** photos and edits survive interruption without requiring a title or description first.

### 08 · Make listing creation faster

- [ ] **08.1** Make “Vendre” lead directly to camera, gallery or resume draft. Verify guest sign-in returns to listing creation.
- [ ] **08.2** Test a photo-first flow through Photos → Product details → Price and delivery → Review and publish. Keep advanced fields optional where applicable.
- [ ] **08.3** Verify automatic orientation, full-photo fit, optional frame fill, neutral backgrounds and image quality guidance. Support easy cover selection and reordering with accessible buttons as well as touch gestures.
- [ ] **08.4** Show an accurate buyer-facing preview. Test the experience with first-time sellers and measure time to publish.

**Target** a simple listing in about one minute. Establish the current baseline before treating this as a release criterion.

### 09 · Make trust signals verifiable

- [ ] **09.1** Audit displayed sales, popularity badges and purchase reviews. Keep engagement metrics separate from confirmed transactions.
- [ ] **09.2** Distinguish verified phone, identity, shop and purchase badges. Explain each badge and display it only when the relevant verification exists.
- [ ] **09.3** Show seller history, delivered orders, fulfillment rate, response time and ratings where there is enough reliable data.
- [ ] **09.4** Explain missing deliveries, incorrect items, refund eligibility, disputes and support before checkout. Link to actual policies and the correct order after purchase.

**Done when** each claim can be traced to a recorded event or an applicable policy, including for a new seller with no history.

### 10 · Simplify discovery, cards and navigation

- [ ] **10.1** Prioritize location, search, categories and products on the first mobile screen. Limit competing promotions, avoid repeated recommendations and preserve scroll position.
- [ ] **10.2** Test compact two-column cards and detailed one-column cards. Verify full images, swipe, quick preview, readable prices, availability and actions without automatic zoom.
- [ ] **10.3** Show recent items and relevant local recommendations. Keep search and category filters accessible after returning from a product.
- [ ] **10.4** Group the sidebar into purchases, seller tools, discovery and help. Keep selling prominent, collapse optional tools and separate administration from shopping.

**Done when** customers can find a product, preview it, return to the same list, start selling and reach their orders without losing context.

## P2 · Discovery, retention and measurement

### 11 · Improve search

- [ ] **11.1** Test French synonyms, local names, spelling mistakes, brand abbreviations, price ranges, condition and location. Include “iphone moins de 150000 à bacongo”.
- [ ] **11.2** Show interpreted filters and let buyers correct them. For empty searches, suggest spelling corrections, nearby locations, related items and saved-search alerts.
- [ ] **11.3** Compare zero-result rates and product clicks before and after changes using the same set of searches.

### 12 · Bring customers and sellers back

- [ ] **12.1** Inventory existing price-drop, back-in-stock, cart, saved-search, followed-shop and draft reminders. Identify gaps and overlapping triggers.
- [ ] **12.2** Add user-controlled preferences, frequency limits and deduplication. Cancel reminders after purchase, publication or opt-out.
- [ ] **12.3** Test personalized arrivals and “Buy again” with current stock, price and seller availability. Check notification links land on the intended item or order.

### 13 · Measure the purchase and seller journeys

- [ ] **13.1** Audit existing events for visit → product view → cart or direct purchase → checkout → payment → delivery → repeat purchase. Track direct purchases separately so bypassing the cart is counted correctly.
- [ ] **13.2** Measure catalog failures, time to first products, zero-result searches, add-to-cart rate, checkout abandonment by step and payment success.
- [ ] **13.3** Track average order value, repeat purchases, cancellations, refunds, seller response times, time to publish, draft completion, revenue and commission by category.
- [ ] **13.4** Document event definitions, denominators and time windows. Compare mobile and desktop, connection quality, city and new versus returning users where data permits.

## P3 · Validate growth experiments

- [ ] **14.1** Pilot loyalty rewards with a defined cost limit. Compare repeat purchases and contribution after rewards against a baseline.
- [ ] **14.2** Connect photo analysis and writing assistance to editable title, category, description, attributes and price suggestions. Use actual comparable listings and disclose when evidence is insufficient.
- [ ] **14.3** Require seller confirmation before publication. Measure completion time, correction rate and listing quality before expanding the pilot.

## Verification checklist for each change

- [ ] Reproduce the original issue or capture the baseline.
- [ ] Add or update regression tests and run the affected suites.
- [ ] Check relevant flows at 320px and 390px, desktop, and on a real phone when hardware behavior matters.
- [ ] Check loading, empty, error, recovery and slow-network states where applicable.
- [ ] Record local results and remaining limitations. Review the diff before an approved release.
- [ ] Record the GitHub commit, deployment status and live verification separately.

## Progress log

| Date | Task | Status | Evidence or blocker | Commit / live result |
| --- | --- | --- | --- | --- |
| 2026-12-19 | Audit | Recorded | Initial review completed. Start with 01.1 to isolate the catalog failure. | No implementation in this entry |
| 2026-12-19 | 01.1 | Open | Live cold starts with the worker allowed and blocked did not reach the catalog request during the observation window. Earlier 503 source still unconfirmed. Repeat with a warmed session and origin logs. | Pending |
| 2026-12-19 | 01.2?01.4 | Locally verified | Chrome at 390px, simulated 503 and reconnect, cached products and confirmed empty response on Home and Products. Optional banner/tag failures with a 900ms catalog delay showed results at 6.2s and 6.3s on local Vite. | Production build passed |
| 2026-12-19 | 01.5 | In progress | Eight catalog tests cover empty results, invalid responses, timeout, 503, network loss, scoped fallback, pagination and cancellation. Still check real offline cold starts, filter retention and service worker updates on a phone. | Pending |
| 2026-12-19 | 02.1–02.3 | Implemented | Separate Buy Now selection for guest and signed-in checkout. Verify real payment returns, delivery totals and cart persistence end to end in staging. | 39 focused tests and production build passed |
| 2026-12-19 | 02.4 | Locally verified | Selected lines, live subtotal and browser-local saved items scoped by account and country. Chrome at 390px with mocked API verified guest checkout selection and save, reload and restore. Verify persisted orders and payment callbacks in staging. | 65 focused tests and production build passed |
| 2026-12-19 | 03.1–03.3 | Locally verified | Synthetic login references matched private stages. Tested country-aware recovery, guest cart merging, expiry and account changes. Chrome at 390px preserved the checkout destination through recovery with mocked API responses. Check live SMS, offline sign-out, shared-device logout and push delivery on a second device in staging. | 76 focused tests and production build passed |
| 2026-12-19 | 04.1–04.3 | In progress | Updated compatible dependencies, repaired browser fixtures and added build revision checks. Critical findings remain. See the release checks for details. | Pending release verification |
| 2026-12-19 | 04.2 | Locally verified | Both audits now show zero critical findings. Migrated Mongoose hooks, update pipelines and Vitest. Local replica set enabled transaction tests. | 355 frontend and 688 backend tests passed |
