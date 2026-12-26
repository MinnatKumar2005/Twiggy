import { canonicalAllergen } from "./commerce-policy";

export interface SafetyDish {
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  allergenInfoKnown?: boolean;
}
export function dietaryIssue(
  dish: SafetyDish,
  profile: { diet: string; allergens: string[] },
) {
  if (
    dish.allergenInfoKnown !== true ||
    !Array.isArray(dish.allergens) ||
    dish.allergens.some(
      (a) =>
        !a.trim() ||
        /^(unknown|not (?:known|available|provided|specified)|n\/a|unspecified|tbd)$/i.test(
          a.trim(),
        ),
    )
  )
    return "Allergen information is unknown. This dish cannot be added or ordered.";
  if (!["veg", "egg", "nonveg"].includes(dish.vegType))
    return "Dietary classification is unknown. This dish cannot be added or ordered.";
  if (profile.diet === "veg" && dish.vegType !== "veg")
    return "This dish does not match your vegetarian preference.";
  if (
    profile.diet === "jain" &&
    (dish.vegType !== "veg" || dish.jainFriendly !== true)
  )
    return "This dish is not marked Jain-friendly.";
  if (profile.diet === "eggetarian" && !["veg", "egg"].includes(dish.vegType))
    return "This dish does not match your eggetarian preference.";
  if (!["veg", "jain", "eggetarian", "nonveg"].includes(profile.diet))
    return "Dietary preference is unknown.";
  const excluded = new Set(profile.allergens.map(canonicalAllergen));
  if (
    dish.allergens.some(
      (a) =>
        excluded.has(canonicalAllergen(a)) ||
        a
          .toLowerCase()
          .split(/[^a-z_]+/)
          .some((term) => excluded.has(canonicalAllergen(term))),
    )
  )
    return "This dish contains an allergen listed in your profile.";
  return null;
}
export const HIGH_VALUE_THRESHOLD_PAISE = 200000;
