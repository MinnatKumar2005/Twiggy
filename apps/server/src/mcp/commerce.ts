import type { AuthUser } from "../auth";
import {
  commerceOperation,
  createOrder,
  createOrderPreview,
  dietaryIssue,
} from "../commerce";
import { getMenu } from "../catalog";
import { userOperation } from "../service";
import { ApiError } from "../errors";
import { restrictionIssue, type Restrictions } from "../restrictions";

export async function scopedMenu(
  user: AuthUser,
  restaurantId: string,
  restrictions: Restrictions,
) {
  const menu = await getMenu(restaurantId);
  if (Object.keys(restrictions).length && menu.dishes) {
    menu.dishes = menu.dishes.filter((d) => {
      const dish = {
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        allergens: d.allergens,
        allergenInfoKnown: d.allergenInfoKnown,
        spiceLevel: d.spice_level,
      };
      return (
        (!user.profile || !dietaryIssue(dish, user.profile)) &&
        !restrictionIssue(dish, restrictions)
      );
    });
  }
  return menu;
}

export async function previewOrder(
  user: AuthUser,
  delivery?: {
    address: string;
    city: string;
    latitude: number;
    longitude: number;
  },
  restrictions: Restrictions = {},
) {
  if (delivery) {
    if (!user.profile) throw new ApiError(409, "Profile is missing.");
    const { userId: _userId, updatedAt: _updatedAt, ...profile } = user.profile;
    await userOperation(user, "PUT", ["me"], {
      ...profile,
      deliveryAddress: delivery.address,
      city: delivery.city,
      latitude: delivery.latitude,
      longitude: delivery.longitude,
    });
  }
  return createOrderPreview(user, restrictions);
}

export async function placePreviewedOrder(
  user: AuthUser,
  input: {
    preview_id: string;
    idempotency_key: string;
    confirmed: true;
    additional_confirmed?: boolean;
    kitchen_note?: string;
  },
  restrictions: Restrictions = {},
) {
  return createOrder(
    user,
    {
      idempotencyKey: input.idempotency_key,
      confirmationId: input.preview_id,
      confirmed: input.confirmed,
      additionalConfirmed: input.additional_confirmed ?? false,
      kitchenNote: input.kitchen_note,
    },
    restrictions,
  );
}

export async function operate(
  user: AuthUser,
  method: string,
  path: string[],
  input?: unknown,
  restrictions: Restrictions = {},
) {
  const result = await commerceOperation(
    user,
    method,
    path,
    input,
    restrictions,
  );
  if (!result.handled) throw new ApiError(404, "Commerce operation not found.");
  return result.data;
}
