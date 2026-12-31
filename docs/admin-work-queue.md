# Admin notifications and work queue

The admin bell counts unread notifications. The admin navigation and command
center count actionable business records. Reading/dismissing an alert cannot
close a business record. Registration after verified email and new listing
creation are informational staff events. Publication fees must be submitted
before an admin validation exists; an unpaid listing does not inflate the
pending-work total. Confirmed automatic PawaPay payments are informational;
failed fulfillment after confirmed payment is a separate PawaPay work queue.

## API

- `GET /api/admin/work-queue`: `counts` by authorized queue,
  `pendingTotal`, `pendingByType`, `urgentCount`, `overdueCount`.
  A missing key means no accessible/actionable module, never a fabricated zero.
  "Overdue" in this response means a record has been awaiting work for over 24h,
  not a contractual SLA. Manual listing receipts and top-ups are counted only
  in payments, not again in products. Provider finalization failures belong to
  the PawaPay queue. A user may have multiple distinct requests.
- `GET /api/admin/work-queue/items?queue=payments&page=1&limit=20`:
  priority-ordered, paginated actionable records with internal deep links;
  omitted queue lists all authorized queues. ID identifies the list item, not
  a notification or a mutation token.
- Existing task endpoints are compatibility reads against the same business
  records. The legacy "mark done" mutation responds with 409; perform the
  existing valid business action instead.

Country and permissions are checked before producing queue data; selection
cannot broaden the staff member's authorized country scope. The client scopes
its shared query by account and country, refreshes after staff events and
mutations, and has a 60-second visible-only reconciliation fallback. No
whole-page refresh is required.

## Delivery

Staff events use the existing durable side-effect / notification dispatch
path, a per-event and per-recipient dedupe key and generic push text (no
private transaction identifiers or allegations). Existing providers and
push authorization settings are respected. A failed background dispatch must
not break a successfully committed signup or order. Real-world push delivery
needs an authorized device subscription.

At 09:00 Congo time (08:00 UTC) a bounded daily reminder checks authorized
pending records older than 24h and sends at most one reminder per staff
member per day. It creates no additional business task. Existing listing
specific reminders remain supported.

## Verification

Unit tests check role and country boundaries, reminder gating and legacy
dismissal rejection. Optional local MongoDB integration (only
`mongodb://127.0.0.1:<port>/workqueue_test`) tests actual aggregation across
collections, cross-country isolation, pagination, unpaid exclusions, duplicate
notifications and immediate count reduction after record processing. No
production admin actions, test registrations, payments or synthetic pushes
are required.
