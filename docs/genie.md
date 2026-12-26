# Genie: Gemini + real MCP tools

Genie runs on the server. The browser sends an authenticated message to `POST /api/genie` and reads a streaming SSE response. The agent connects over Streamable HTTP to `GENIE_MCP_URL` using the official MCP client, discovers the eight tool schemas and gives those declarations to Google's official `@google/genai` SDK. Function calls from Gemini are executed with `client.callTool`; their actual results are returned to Gemini. The web agent never imports restaurant search, cart mutation, pricing or order services.

## Configure and run

Add these **server-only** variables to `apps/web/.env.local`:

```dotenv
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite
GENIE_MCP_URL=http://127.0.0.1:3300/mcp
```

Use a Gemini API key issued in Google AI Studio. Do not use a `NEXT_PUBLIC_` prefix, commit the key, put it in client configuration, or paste it into chat. Model selection is configurable. The MCP service and website must use the same PostgreSQL database. Remote MCP URLs require HTTPS.

From the root:

```powershell
npm install
npm run db:generate
npm run db:migrate
npm run data:import
npm run mcp:start
```

In another terminal:

```powershell
npm run dev
```

Visit `http://127.0.0.1:3200`, sign up or log in, and open Ask Genie. Save your city, address and coordinates in Profile for delivery quotes. Restart Next.js after changing the key. Without a key, the authenticated endpoint returns an explicit configuration error; there is no canned AI fallback. Google API/network/quota failures are shown as errors without exposing provider messages or credentials.

## Conversation behavior

Gemini extracts active diet, allergens, cuisine, spice, budget and ETA preferences from the conversation. It sees the current real cart, saved profile, focused dish and recent messages/tool results. Restrictions persist in the user's conversation, including across reloads. Omitted preferences are retained on follow-ups; conversation allergens accumulate conservatively. Start a new conversation to clear conversational preferences. Saved-profile diet and allergens are always enforced and cannot be weakened by model instructions. Profile changes remain available in the normal Profile page.

Genie uses real menus for dish facts, and server-calculated quotes for final totals. Budget includes taxes and delivery. A request with missing essential information should produce one concise question. “Make it two” uses an absolute quantity. Swaps retrieve the menu, remove the previous item and add the alternative with the original quantity. A swap uses separate real tool calls, so a later failure may leave the earlier removal committed; Genie must disclose that and the live cart reflects it. Dessert additions stay with the current restaurant unless the user chooses to change it.

The same eight MCP tools serve both the web agent and external clients. `add_to_cart` now accepts optional `operation: "add" | "set" | "remove"` (default `add`). `set` accepts 0–99 as an absolute quantity; `remove` removes that dish; ordinary additions still require a positive quantity. This avoids a private cart-editing API for the agent. A short-lived bearer credential belongs to the authenticated website user and carries server-stored conversational restrictions. The frontend never supplies an owner ID or receives this credential. Credentials are revoked after each turn.

Common backend commerce checks enforce profile diet/allergens; conversation-specific diet, allergens, spice, budget and ETA also run in the shared backend service. Checkout checks the constraints again inside the order transaction. Cuisine and restaurant preferences guide discovery rather than silently changing the selected kitchen. A quote cannot be fabricated by Gemini.

The UI streams answer text and shows actual tool starts/results with durations and expandable arguments/results. “Retrieving menu and allergen information” represents a real `get_menu` call. “Updating your cart and checking restrictions” represents a real cart operation whose backend checks those restrictions. Status messages such as “Understanding your preferences” are separate from tool execution traces. Gemini thought parts/signatures are never rendered or stored as conversation text; opaque function-call signatures are preserved only in memory while completing that turn.

Before ordering, Genie calls `preview_order`. The UI displays the backend total and a **Confirm order** button. A model-generated `confirmed:true` is insufficient: the agent's executor requires an authenticated confirmation for the same saved preview and supplies a stable idempotency key. Cart changes and non-confirming subsequent turns require a fresh preview. No purchase is inferred from “find”, “show me” or a menu recommendation.

One turn per user runs at a time, enforced with a PostgreSQL lease. Turns have a 150-second deadline, 10 model/tool rounds and a 20-call limit. Stop/disconnect aborts the ongoing request; completed mutations remain committed and are never silently replayed. The cart refreshes after mutations and completion. A failed or interrupted operation should be checked against the live cart before retrying.

## Check the features

1. Ask “Find vegetarian food under ₹300 in Bengaluru.” Check that actual search/menu tool traces appear and the response references database menu items.
2. Select one named dish: “Add the [dish name] you suggested.” Then “Make it two.” Check the cart quantity becomes exactly 2.
3. Ask “Swap [dish name] for something less spicy.” Check menu retrieval, removal and replacement traces. Quantity should be retained and the new spice level lower.
4. Ask “Add a dessert.” The agent should use the current restaurant's menu and preserve restrictions. If several choices are ambiguous, it should ask one short question.
5. Ask for peanut-free/Jain/eggetarian options, a particular cuisine/restaurant, or delivery within a time limit. Inspect the restriction badges and real tool results. Missing location must not produce an invented ETA.
6. Ask “Show checkout.” Compare its total with the backend quote. No order should be placed until you click Confirm order.
7. Reload, select the conversation, and check messages, restriction badges and saved tool activity.
8. Stop during a response. Completed changes should remain visible; the next request should work after cleanup.

## Tests and limitations

```powershell
npm run test:mcp
npm run test:agent
npm run test:auth
npm run typecheck
npm run lint
npm run build
```

Agent integration tests use the real HTTP MCP service, official MCP client, original imported dataset and local test PostgreSQL database. Only the language-model provider is scripted for deterministic tests; there are no mocked commerce/MCP responses. They cover multi-turn context, quantity setting, swaps, restriction enforcement, tool traces, thought filtering, ownership, concurrent turns, explicit purchase confirmation and failure cleanup. A separate live Gemini test runs only when `GEMINI_API_KEY` is available to the test process. Without a key, live model interpretation and answer quality cannot be verified.

The existing `test:mcp` suite checks all eight external tools. Website tests check authentication, ownership, commerce and the authenticated agent endpoint. No real payment, courier or restaurant-acceptance integration is added; order lifecycle simulation remains explicitly configured separately.

Google SDK reference: https://googleapis.github.io/js-genai/

The [central safety engine](safety.md) now enforces unknown-allergen protection, secure single-use checkout confirmations and additional high-value consent for every client. Authenticated literal chat affirmations are bound to the saved preview in code; Gemini cannot infer or fabricate consent.
