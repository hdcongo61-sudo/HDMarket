# Listing publication reliability

## Photo staging

The authenticated seller sends each optimized image independently through
`POST /api/products/media/stage/:key`, while continuing the product form. The
browser stores the file and a random photo-revision key in its account/market-
scoped IndexedDB draft; on resume, `GET` of that key checks whether the backend
already received the image before resending bytes. Two client transfers can
run concurrently. The server admits at most two uploads per account and four
at once per process, with a 15 MiB limit per photo and an 80 Pending-photo
quota per owner/market. Existing video/PDF submission is unchanged.

The final product create/update resolves staged keys in the requested image
order on the server. It never trusts a browser-provided Cloudinary URL.
Staged images must belong to the authenticated uploader and listing market.
Content signatures, deterministic storage IDs, upload leases, and provider
dimensions protect the receipt. Unclaimed media is checked by a bounded,
hourly cleanup after seven days; published image references are checked before
deletion. Older clients may still submit multipart images. iOS and other
mobile operating systems can suspend or terminate network requests when a
PWA closes: do not describe this feature as guaranteed continuous background
transfer. Returning to the saved form reconciles each photo and resumes
only missing uploads. An unavailable local draft store warns that recovery
is unavailable; new listing submission requires a durably stored creation
reference to safely recover uncertain responses.

The new listing reference is retained across reloads and checked by exact
seller/market/reference rather than guessing from the title. Existing
listing editing can restore a matching edit draft but will not replay a stale
one over a changed listing. Cover, descriptions, and variant indices are
associated with the final ordering.

## Listing fee validation

An initial listing fee now binds to the price revision, the canonical pricing
fingerprint and highest variant reference price on the server. Both provider
confirmation and manual review reject stale pricing. A payable price/variant
increase on an already-approved listing leaves its accepted pricing public
until the complement is verified; concurrent payment transitions and seller
price edits use conditional writes. For legacy receipts without a fingerprint,
validation checks the stored reference and only accepts compatible pricing.
Disabled and rejected listings may not be made public by old payments or
unsupported re-enable operations. A verified proof is never automatically
refunded or charged again by this change. A stranded initial PawaPay
preparation lock can be reclaimed after five minutes only if no receipt or
active/confirmed checkout exists; the old worker must acquire an atomic
initiation claim before contacting the provider. Manual proof or top-up
ambiguity remains blocked for a verifier to reconcile instead of risking a
duplicate payment.

If the seller proposes unpaid variant pricing and a simultaneous change to
the photo layout, the form asks the seller to save photos separately or
complete/cancel the pricing request. This prevents shifting variant indices
against a different set of accepted images.

## Deployment

Deploy **backend first**, verify its new authenticated staging/receipt routes
and payment validation, then publish the frontend that uses those routes.
No data migration or new infrastructure is required. No existing listing or
real payment should be changed during test verification. Monitor staging
errors, memory and payment-review conflicts after release; confirm suspension
and resume once on a genuine iPhone PWA before declaring physical-device
coverage.
