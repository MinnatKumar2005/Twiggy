import { z } from "zod";
import { restrictionsSchema } from "../restrictions";
export const previewSchema = z.object({
  id: z.string(),
  totalPaise: z.number().int(),
  expiresAt: z.string(),
  idempotencyKey: z.uuid(),
  requiresAdditionalConfirmation: z.boolean().default(false),
});
export const stateSchema = z.object({
  restrictions: restrictionsSchema.default({}),
  focusDishId: z.string().optional(),
  preview: previewSchema.nullable().default(null),
});
export const turnSchema = z.strictObject({
  conversationId: z.string().min(1).max(100).optional(),
  message: z.string().trim().min(1).max(4000),
  approval: z
    .strictObject({
      previewId: z.string().min(1).max(100),
      additionalConfirmed: z.boolean().default(false),
    })
    .optional(),
});
export type AgentEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "status"; message: string }
  | { type: "restrictions"; restrictions: z.infer<typeof restrictionsSchema> }
  | { type: "text"; delta: string }
  | {
      type: "tool_start";
      id: string;
      name: string;
      label: string;
      arguments: Record<string, unknown>;
    }
  | {
      type: "tool_end";
      id: string;
      name: string;
      success: boolean;
      durationMs: number;
      result: Record<string, unknown>;
    }
  | { type: "preview"; preview: z.infer<typeof previewSchema> }
  | { type: "done" }
  | { type: "error"; message: string; code: string };
