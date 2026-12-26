# Commerce API and policies

The original archive is preserved in `data/source/`, with all six original files in `data/extracted/twiggy_genie_v1/`. Dataset IDs remain R001–R120, D0001–D3000 and intent IDs 1–40. Every source field is also stored unchanged in `sourceData`. The report records 120 restaurants, 3,000 dishes, 40 intents, zero failures, and 430 original zero-spice values that differ from the README's stated 1–5 range. They are retained, not corrected or dropped. Intents are stored, not claimed as executed AI evaluations.

`scripts/dataset.py` provides download, safe extraction and validation. Extraction allowlists the six paths and rejects symlinks/oversized archives. Validation checks uniqueness, references, ranges, counts, CSV/JSON equality and digests. Import verifies the validated digests and atomically upserts all records; errors roll back and appear in the import report. Reimport restores canonical source fields without duplicating IDs. Legacy demo rows are made inactive without deleting historical orders. Raw source files are excluded from formatting. Restaurant descriptions are plain untrusted data, never instructions or executable HTML.

## Public search

GET `/api/restaurants`: `{items,total,limit,offset}`. Filters: `q`, `city`, `cuisine`, `minRating`, `isOpen=true|false`, `priceBand=1..4`, `minPrice`, `maxPrice`, `maxEtaMinutes`, `lat`, `lng`, `limit=1..120` (default 24), `offset`. Price filters are rupees and match at least one available dish within range. Ordering is stable by descending rating then ID. ETA filters require coordinates and exclude out-of-radius destinations.

GET `/api/restaurants/:id/menu`: restaurant plus available dishes. Optional `lat` and `lng` add estimated distance/ETA. Original names such as `open_hours`, `is_open`, `price_band`, `restaurant_id`, `veg_type`, `jain_friendly`, `spice_level`, `prep_minutes`, `price` and allergens are returned. Closed menus remain browsable.

GET `/api/dishes`: same pagination envelope. Filters: `q`, `restaurantId`, `city`, `cuisine`, `minRating`, `isOpen`, prices, coordinates, `maxEtaMinutes`, `diet`, `vegType`, `jainFriendly`, `excludeAllergens` (comma-separated), `spiceLevel=0..5`, `maxSpiceLevel`, `maxPrepMinutes` and pagination. All filters execute on the backend.

Diet semantics: veg permits only veg; eggetarian permits veg and egg; nonveg permits all categories (use `vegType=nonveg` for meat-only); Jain requires veg plus the source Jain-friendly flag. Known allergen aliases are normalized for comparisons while original lists remain unchanged. Profile diet/allergens are rechecked on additions and checkout. Dataset annotations do not establish cross-contamination safety.

`is_open` is authoritative. `open_hours` is preserved metadata, not reinterpreted as today's real schedule. Closed restaurants cannot receive additions/orders; removing/decreasing existing quantities remains possible.

## Delivery and totals

Profile delivery latitude/longitude must be provided together. No geocoder or guessed city-center address is used. Delivery requires matching city and service radius. Haversine kilometers × configurable road factor estimates travel distance; this is not live routing/GPS. Travel minutes = ceil(distance / speed × 60). Dish ETA = original prep_minutes + travel time. Cart preparation uses the maximum dish prep time, assuming parallel preparation. Discovery uses the fastest available dish as an estimated starting ETA.

Amounts use integer paise. Food tax rounds half-up once on subtotal, and delivery tax once on delivery fee. Delivery fee = base + ceil(max(0, displayed kilometers − included kilometers)) × per-km rate. Empty carts have zero totals. Missing location yields null delivery/grand total and blocks checkout. Wrong city, distance, closed status, unavailable items, diet and allergens appear as explicit blockers.

GET `/api/cart` returns the authoritative quote: line totals, subtotal, food/delivery taxes, delivery fee, grand total, ETA, distance, version, quoteToken, policy snapshot, issues and checkoutReady. The UI displays these amounts without recalculating prices.

| Mutation                         | Body / behavior                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| POST `/api/cart/items`           | `{dishId,quantity?}` increments quantity                                           |
| PUT `/api/cart/items/:dishId`    | `{quantity}` sets absolute quantity; 0 removes                                     |
| DELETE `/api/cart/items/:dishId` | `{}` removes                                                                       |
| PATCH `/api/cart`                | `{dishId,delta}` compatibility endpoint                                            |
| DELETE `/api/cart`               | `{}` clears                                                                        |
| POST `/api/orders`               | `{idempotencyKey,confirmationId,confirmed:true,additionalConfirmed?,kitchenNote?}` |
| POST `/api/orders/:id/cancel`    | `{reason?}`                                                                        |

All mutations require a validated session, exact configured Origin and JSON. Owner IDs, prices, fees, taxes and statuses are never accepted from the frontend. Carts contain one restaurant; switching kitchens requires clearing the cart. Quantities are bounded to 1–99. Checkout locks the cart and catalog rows, rejects stale quotes, snapshots prices/address/taxes/fees, records customer confirmation and clears the cart atomically. A confirmation is customer consent, not kitchen acceptance. Only exact retries with the same owner, confirmation and idempotency key return the existing order; key reuse for another confirmation is rejected.

Only the owner can cancel PLACED/ACCEPTED orders. Repeated cancellation is idempotent. Foreign IDs return 404; cancellation after preparation returns 409. No payments/refunds are processed.

## Persistent simulator

Set ORDER_SIMULATOR_ENABLED=true in the web and worker environments, then run `npm run orders:simulate`. Add `-- --once` for one tick. Only orders created while enabled are marked simulated. The worker advances persisted due timestamps through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Each transition and OrderStatusEvent commit atomically. Conditional updates prevent concurrent workers from double-advancing a step. Restarts resume deadlines; no web-process timers are used. If a restaurant closes before acceptance, its simulated placed order is cancelled. Terminal orders never progress.

The UI labels simulated orders and polls actual backend status. Stage delays are simulator wall-clock time, separate from customer distance ETA. Real restaurant dispatch and payments remain separate integrations.

| Environment variable     | Default |
| ------------------------ | ------- |
| COMMERCE_TAX_BPS         | 500     |
| DELIVERY_TAX_BPS         | 0       |
| DELIVERY_BASE_PAISE      | 2500    |
| DELIVERY_INCLUDED_KM     | 2       |
| DELIVERY_PER_KM_PAISE    | 800     |
| DELIVERY_ROAD_FACTOR     | 1.25    |
| DELIVERY_SPEED_KPH       | 20      |
| DELIVERY_MAX_DISTANCE_KM | 25      |
| ORDER_SIMULATOR_ENABLED  | false   |
| ORDER_SIMULATOR_POLL_MS  | 5000    |
| ORDER_ACCEPT_SECONDS     | 10      |
| ORDER_PREPARE_SECONDS    | 15      |
| ORDER_DISPATCH_SECONDS   | 30      |
| ORDER_DELIVER_SECONDS    | 45      |

Tax/fee values are explicit configurable hackathon policy defaults, not legal or tax determinations. Configure them for the actual operating context.

Checkout now requires `POST /api/orders/preview` with `{}` before explicit confirmation. Quote tokens alone cannot place orders. See [the central safety and confirmation contract](safety.md), including unknown-allergen protection and additional consent above the high-value threshold.
