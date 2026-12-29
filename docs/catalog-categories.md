# HDMarket catalog categories

## Why this change
The public catalog audit on 29 December returned 92 approved/visible products:
65 furniture, 25 decoration, one fashion and one football product. The existing
14 main categories and 91 subcategories are retained. The previous navigation
often sent a family link to its first child; e.g. `/categories/home` incorrectly
filtered an exact legacy category string rather than showing the whole family.

## Buyer-facing structure
- All main categories and older links resolve to their complete catalog family.
  The original furniture and decoration links remain valid even if an admin
  adds more specific leaves in the future.
- Live product counts respect the selected market, approved listings, verified
  publication and seller visibility. The home shortcuts prioritize populated
  families, with every family accessible in the accent-insensitive category
  browser. When a counter request fails, it is unknown, not falsely zero.
- The Maison catalog exposes 15 browse collections. They use explicit category
  assignments when available and narrowly scoped, accent-insensitive product
  title terms inside the corresponding historical category otherwise. A product
  may legitimately appear in more than one collection, so collection counts
  must not be summed. These filters do not modify any listing.
- Real categories and browse collections are distinct. Only persisted category
  IDs are selectable when creating or editing an announcement.

## Admin activation
In **Paramètres → Catégories**, use **Enrichir Maison & Jardin → Prévisualiser
les ajouts** to preview the new leaves. Confirm the preview to create only
missing leaves under the existing Maison root. Existing/deleted categories,
names, slugs, ordering, product records, publication fees and listing URLs are
not changed. Existing products remain searchable through the browse collections;
sellers can select the detailed categories for new listings after activation.
There is no startup migration, and applying the preset again is safe. Conflicts
are skipped and reported, not renamed or reactivated. Admin actions are audited.
