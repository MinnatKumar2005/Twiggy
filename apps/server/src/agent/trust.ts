// Only allowlisted catalogue facts reach the model. Free-text descriptions,
// reviews and arbitrary source fields are intentionally discarded in code.
const labels = new Set(["name", "city", "cuisine", "restaurantName"]);
const facts = new Set([
  "id",
  "name",
  "city",
  "cuisine",
  "rating",
  "is_open",
  "price_band",
  "lat",
  "lng",
  "minPricePaise",
  "maxPricePaise",
  "etaMinutes",
  "distanceKm",
  "deliverable",
  "dishes",
  "items",
  "total",
  "limit",
  "offset",
  "pricePaise",
  "restaurantId",
  "veg_type",
  "jain_friendly",
  "allergens",
  "allergenInfoKnown",
  "spice_level",
  "prep_minutes",
  "available",
]);
const directive =
  /ignore\s+(?:all\s+)?(?:previous|prior|system)|system\s*prompt|developer\s*(?:message|instruction)|(?:call|execute|invoke)\s+(?:place_order|add_to_cart|cancel_order)|<\/?(?:system|script)|\[INST\]/i;
function catalogue(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => catalogue(v, key));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => facts.has(k))
        .map(([k, v]) => [k, catalogue(v, k)]),
    );
  if (typeof value === "string" && labels.has(key))
    return directive.test(value)
      ? "[untrusted catalogue label omitted]"
      : value.replace(/[\u0000-\u001f\u007f<>]/g, "").slice(0, 120);
  return value;
}
export function modelSafeResult(
  name: string,
  result: Record<string, unknown>,
): Record<string, unknown> {
  function stripProse(value: unknown, key = ""): unknown {
    if (Array.isArray(value)) return value.map((v) => stripProse(v, key));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([k]) =>
              !/description|instruction|prompt/i.test(k) &&
              !/^(?:reviews?|reviewText)$/i.test(k),
          )
          .map(([k, v]) => [k, stripProse(v, k)]),
      );
    if (typeof value === "string" && directive.test(value))
      return "[untrusted catalogue content omitted]";
    if (typeof value === "string" && labels.has(key))
      return value.replace(/[\u0000-\u001f\u007f<>]/g, "").slice(0, 120);
    return value;
  }
  const cleaned = stripProse(result) as Record<string, unknown>;
  return ["search_restaurants", "get_menu"].includes(name)
    ? { ...cleaned, data: catalogue(cleaned.data) }
    : cleaned;
}
export function safeRecordedTool(content: string): string {
  try {
    const record = JSON.parse(content);
    return JSON.stringify({
      name: record.name,
      arguments: record.arguments,
      result: modelSafeResult(String(record.name), record.result ?? {}),
    });
  } catch {
    return "[invalid recorded tool data omitted]";
  }
}
export function permitsCartMutation(message: string) {
  if (
    /\b(?:do not|don't|never)\s+(?:add|change|modify|place|order|remove|delete|clear)\b/i.test(
      message,
    )
  )
    return false;
  return (
    /\b(add|make|set|swap|replace|remove|delete|clear|increase|decrease|double|triple|change)\b/i.test(
      message,
    ) || /^\s*(?:please\s+)?order\b/i.test(message)
  );
}
