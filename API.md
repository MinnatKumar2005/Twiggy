# HTTP API

Native web: `http://127.0.0.1:3200/api`. MCP service: `http://127.0.0.1:3300`. No public URL is configured. JSON is required for writes. Browser writes require the exact configured Origin and a valid session, except signup/login and the explicit public evaluation-token contract.

## Authentication/profile

| Method/path             | Input/result                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| POST `/api/auth/signup` | `{name,email,password}`; password 12-128 characters; Argon2id and new session.                                              |
| POST `/api/auth/login`  | `{email,password}`; validates credentials, sets HttpOnly cookie.                                                            |
| GET `/api/auth/session` | Current public user or `{user:null}`.                                                                                       |
| POST `/api/auth/logout` | `{}`; revokes session/expires cookie.                                                                                       |
| GET `/api/me`           | Current account/profile.                                                                                                    |
| PUT `/api/me`           | Complete strict profile: `name,phone,deliveryAddress,city,latitude,longitude,diet,allergens,budgetPaise,preferredCuisines`. |

Diet: `veg|nonveg|jain|eggetarian`. Both coordinates are supplied together or both null. Email belongs to the account and is returned with the profile. Sessions have seven-day maximum plus idle expiry/revocation. Production uses Secure `__Host-twiggy_session`.

## Exact evaluation token

POST `/api/eval/token` on either service:

```json
{ "diet": "veg", "allergens": ["peanuts"], "city": "Bengaluru", "budget": 500 }
```

Only response field: `{"token":"generated bearer credential"}`. Each valid call creates a fresh disabled-password user/profile/cart. Extra owner IDs are rejected. The bearer works on `/mcp` sharing the database. Default TTL is one hour; configurable range 60-86400 seconds. MCP POST `/api/eval/token/revoke` with the bearer revokes it. No usable token is stored in source/reports.

## Catalogue and units

GET `/api/restaurants`: `q,city,cuisine,diet,minRating,isOpen,minPrice,maxPrice,priceBand,maxEtaMinutes,lat,lng,limit,offset`. Price filters are **rupees**. Coordinates are required for ETA filtering. Dietary/price/ETA matching uses eligible available dishes, not an unrelated dish's preparation time.

GET `/api/restaurants/:id`: details and menu. GET `/api/dishes`: filters plus `restaurantId,diet,vegType,jainFriendly,excludeAllergens,spiceLevel,maxSpiceLevel,maxPrepMinutes`; exclusions are comma-separated. Original source fields and identifiers are preserved alongside UI fields. Amounts ending `Paise` are integer paise; `price` is rupees. ETA is preparation plus distance-based travel with configurable road factor/speed/radius. Unknown allergy data cannot be inferred safe from prose.

## Cart/order

| Method/path                          | Input/result                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| GET `/api/cart`                      | Owner's live backend quote/issues/items.                                            |
| POST `/api/cart/items`               | `{dishId,quantity}` adds positive quantity.                                         |
| PUT `/api/cart/items/:dishId`        | `{quantity}` absolute quantity; zero removes.                                       |
| DELETE `/api/cart/items/:dishId`     | Remove own item.                                                                    |
| DELETE `/api/cart`                   | Clear own cart.                                                                     |
| POST `/api/orders/preview`           | Current cart/profile quote; see exact commerce schema.                              |
| POST `/api/orders`                   | `{confirmationId,idempotencyKey,confirmed:true,additionalConfirmed?,kitchenNote?}`. |
| GET `/api/orders/:id`                | Owned order snapshot/events.                                                        |
| POST `/api/orders/:id/cancel`        | `{reason?}`; PLACED/ACCEPTED only.                                                  |
| GET `/api/orders/history`            | `limit,offset,status`, no owner override.                                           |
| GET `/api/orders/:id/tracking`       | Owned ETA and timeline.                                                             |
| GET `/api/orders/events?orderId=...` | Authenticated SSE snapshots; foreign IDs denied; revoked sessions closed.           |

Preview returns `cart,preview_id,confirmation_id,expires_at,requires_additional_confirmation`. Missing ID means checkout is blocked. Any cart edit invalidates old IDs. Full total includes food/delivery tax and delivery fee. Additional high-value consent does not override an exceeded profile/conversation budget. Stable UUID idempotency keys make retries safe.

## Agent, memory/admin/readiness

`GET/POST /api/conversations`, `GET /api/conversations/:id`, `POST /api/conversations/:id/messages`: owner-scoped messages. POST `/api/genie` accepts `{conversationId?,message,approval?:{previewId,additionalConfirmed}}` and streams `conversation,status,restrictions,text,tool_start,tool_end,preview,done,error`. Abort stops generation, not completed cart changes.

`GET/POST /api/favourites`, `DELETE /api/favourites/:restaurantId`, `GET /api/preferences/summary`, `GET/PUT /api/preferences`, `GET /api/tool-logs`: private memory/audit data. Reserved order-derived memory cannot be overwritten by arbitrary preference requests. Legacy evaluation reads remain owner-scoped.

`GET /api/admin`, `GET /api/admin/evaluations[/runId]`: current database ADMIN role required. No public endpoint starts billable evaluations or grants roles. GET `/api/health` (web), GET `/health` (MCP): actual database readiness, no credentials.

## Errors

400 validation/malformed/duplicate parameters; 401 missing/expired/revoked identity; 403 CSRF/admin denial; 404 missing/foreign object; 409 unsafe dish/closed restaurant/stale preview/invalid transition; 413 oversized; 415 unsupported media; 429 throttling; 503 missing model/service configuration. MCP tool failures use typed `{ok:false,data:null,error:{code,status,message,retryable}}`; bearer failures include a challenge. Unexpected internals/keys are not returned.

Exact field schemas are advertised by MCP `tools/list`; additional REST details are in [docs/commerce.md](docs/commerce.md). Unknown owner/pricing fields are rejected.
