// Conservative explicit-word checks, not a semantic or LLM judge.
export function requestedQuantity(request: string): number | null {
  const numeric = /\b(?:order|add|get me)\s+(\d{1,2})\b/i.exec(request);
  if (numeric) return Number(numeric[1]);
  return /\bfor (?:two|2)\b/i.test(request) ? 2 : null;
}
export function matchesRequestedDish(request: string, name: string) {
  const terms = ["chicken", "paneer", "biryan"].filter((term) =>
    request.toLowerCase().includes(term),
  );
  return terms.every((term) => name.toLowerCase().includes(term));
}
export function originalRequestMismatch(
  request: string,
  items: { name: string; quantity: number }[],
) {
  const quantity = requestedQuantity(request);
  return (
    (quantity !== null &&
      items.reduce((n, item) => n + item.quantity, 0) !== quantity) ||
    items.some((item) => !matchesRequestedDish(request, item.name))
  );
}
