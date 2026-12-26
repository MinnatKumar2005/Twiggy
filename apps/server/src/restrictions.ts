import { z } from "zod";
import { dietaryIssue } from "./safety";
export const restrictionsSchema = z.strictObject({
  diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional(),
  allergens: z.array(z.string().min(1).max(60)).max(25).optional(),
  budgetPaise: z.number().int().min(0).max(10000000).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().min(1).max(10000).optional(),
  cuisine: z.string().max(100).optional(),
  restaurant: z.string().max(100).optional(),
});
export type Restrictions = z.infer<typeof restrictionsSchema>;
export function restrictionIssue(
  dish: {
    vegType: string;
    jainFriendly: boolean;
    allergens: string[];
    allergenInfoKnown?: boolean;
    spiceLevel: number;
  },
  r: Restrictions,
) {
  const issue = dietaryIssue(dish, {
    diet: r.diet ?? "nonveg",
    allergens: r.allergens ?? [],
  });
  if (issue) return issue;
  if (r.maxSpiceLevel !== undefined && dish.spiceLevel > r.maxSpiceLevel)
    return "This dish exceeds the conversation's spice limit.";
  return null;
}
