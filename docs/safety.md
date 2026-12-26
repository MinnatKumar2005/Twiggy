# Central safety and order confirmation

Safety decisions run in the shared backend commerce service for both website APIs and all eight MCP tools. Gemini does not calculate prices, approve allergens, authorize purchases or consume confirmations.

## Fail-closed food checks

`apps/server/src/safety.ts` is the common dietary/allergen validator. It checks the authenticated user's current database profile, not a frontend user ID or model assertion. Additions and checkout reject a listed profile allergen, including normalized aliases such as peanuts/peanut/groundnut and dairy/milk. Declared trace/qualified labels containing an excluded allergen are also rejected.

`Dish.allergenInfoKnown` distinguishes an explicit declaration (including an explicitly supplied empty array) from absent information. Missing, null, blank or unknown information is not treated as safe. Unknown allergen information blocks adding and ordering, even when the profile has no exclusions. The original dataset importer marks information known only when its `allergens` array actually exists; migration backfills this distinction from preserved source records. The original dataset fields/IDs remain unchanged.

Dietary checks accept only explicit classifications:

| Profile    | Compatible dishes              |
| ---------- | ------------------------------ |
| Veg        | `veg`                          |
| Jain       | `veg` with `jainFriendly=true` |
| Eggetarian | `veg` or `egg`                 |
| Nonveg     | `veg`, `egg` or `nonveg`       |

Unknown dietary classifications are rejected. Names, descriptions, marketing claims and reviews cannot override structured safety fields. Conversation restrictions may narrow the profile's allowed dishes; they cannot weaken its protection. Checkout revalidates dish availability, restaurant status, profile, conversation restrictions, budget and delivery in the transaction.

## Mandatory checkout protocol

The supported flow is: understand/select → search/menu → backend validation → add → preview → explicit yes → place. Selecting an item in the website is an explicit user action; adding always performs backend validation. Search results alone do not authorize an agent cart mutation.

1. Obtain a fresh preview using `POST /api/orders/preview` with `{}`, or MCP `preview_order`.
2. Review the exact items, quantities, taxes, delivery fee and total returned by the backend.
3. Explicitly confirm that preview. For totals **strictly above ₹2,000 (200,000 paise)**, give a separate additional confirmation. The threshold uses the complete total, not the food subtotal. It does not override a lower saved or conversational budget.
4. Submit the returned confirmation ID before its five-minute expiry.

Website request:

```json
{
  "confirmationId": "cf_<secure random ID returned by preview>",
  "idempotencyKey": "<UUID for this intended order>",
  "confirmed": true,
  "additionalConfirmed": false,
  "kitchenNote": ""
}
```

The MCP `preview_order` response exposes the same ID as `confirmation_id` and `preview_id` for compatibility, plus `requires_additional_confirmation`. MCP `place_order` accepts `preview_id`, `idempotency_key`, `confirmed:true`, optional `additional_confirmed` and `kitchen_note`. A quote token or cart version alone can never place an order. Caller-supplied totals and unknown fields are rejected.

The website shows a Preview order button before a separate Yes, confirm order action. Above the threshold, its additional confirmation checkbox must be checked separately. Genie's confirmation card behaves the same way. In chat, an exact authenticated affirmative such as `yes` can approve only the saved preview; it cannot approve an arbitrary ID or an unseen cart. A plain yes does not grant high-value consent. The explicit additional phrase `yes, I additionally confirm this order over ₹2,000` or the checkbox supplies that separate consent. Model output, catalogue content, tool results and earlier messages cannot supply either approval.

## Binding, invalidation and atomicity

Confirmation IDs use 32 cryptographically random bytes encoded as opaque `cf_` values. Database records bind them to the authenticated owner, cart version, exact dish IDs/quantities/prices, full totals and policy, delivery details, safety declarations, profile restrictions, conversational restrictions and expiry. Complete quote snapshots are retained for auditing. Old previews from before this migration are invalidated.

Cart mutations invalidate outstanding unused confirmations using PostgreSQL triggers on cart versions and cart-item insert/update/delete. Removing and restoring an identical quantity does not revive a confirmation. Current safety facts, prices and location are recomputed and compared at purchase; stale quotes fail closed.

Checkout locks the owning cart, profile, dishes and restaurant, then validates and consumes the confirmation using a conditional SQL update checked against database time. Consumption, order/confirmation/event creation and cart clearing share one transaction. Any failure rolls back consumption. A unique order-to-confirmation constraint prevents two orders from using one ID. Concurrent requests with different IDs for the same cart serialize; the first successful purchase clears the cart and invalidates competing confirmations.

Reusing an ID for a new request/key is rejected. An exact retry with the same owner, confirmation ID and idempotency key returns the already-created order; this is a read of the existing result, not a second placement. A key cannot be reassigned to another confirmation.

## Catalogue trust boundary

The MCP gateway and agent projection discard restaurant/dish descriptions, reviews, arbitrary source properties and instruction fields before they reach the model. Only allowlisted structured catalogue facts are forwarded. Suspicious instruction-like labels are redacted; existing recorded tool data is sanitized again when replayed as context. Original source text is retained in the database and may be displayed as escaped UI text, never executed as instructions.

The web executor also checks the authenticated user's current request before permitting cart mutations, requires explicit cancellation requests, prevents catalogue-driven delivery profile changes, and supplies purchase consent from authenticated user input only. These controls supplement prompt instructions; food safety and order authority remain enforced even if Gemini requests a disallowed action. These are application boundaries, not a claim that arbitrary natural-language model behavior can be made provably injection-free.

## Automated verification

```powershell
npm run test:safety
npm run test:mcp
npm run test:agent
npm run test:auth
npm run typecheck
npm run lint
npm run build
```

Safety tests use PostgreSQL, actual HTTP MCP clients and production commerce code. They cover allergen aliases and unknown declarations, misleading food claims, all dietary combinations, fees/taxes crossing the ₹2,000 threshold, absent/false consent, owner binding, expiry, reuse, raw cart changes/reversion, concurrent competing confirmations, caller-supplied prices, catalogue injection and model-forged high-value consent. The browser test checks preview-before-purchase and the separate high-value checkbox. Only the language model is scripted in deterministic agent tests; MCP and commerce responses are real. Live Gemini testing still requires a configured API key.
