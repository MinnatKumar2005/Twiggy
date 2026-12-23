ALTER TABLE "User" ADD CONSTRAINT "User_email_normalized" CHECK ("email" = lower(trim("email")));
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_budget_positive" CHECK ("budgetPaise" >= 0);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_price_positive" CHECK ("pricePaise" > 0);
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_quantity_range" CHECK ("quantity" BETWEEN 1 AND 99);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_range" CHECK ("quantity" BETWEEN 1 AND 99);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_price_positive" CHECK ("unitPricePaise" > 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_total_valid" CHECK ("totalPaise" >= "deliveryFeePaise" AND "deliveryFeePaise" >= 0);
ALTER TABLE "ToolExecutionLog" ADD CONSTRAINT "ToolExecutionLog_duration_valid" CHECK ("durationMs" >= 0);
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_delivery_valid" CHECK ("deliveryMinutesMin" > 0 AND "deliveryMinutesMax" >= "deliveryMinutesMin");
