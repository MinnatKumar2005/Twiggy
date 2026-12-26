export interface MenuItem {
  allergenInfoKnown?: boolean;
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  vegetarian: boolean;
  pricePaise: number;
  restaurantId: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  spice_level: number;
  prep_minutes: number;
  rating: number;
  available: boolean;
}
export interface Restaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  time: string;
  image: string;
  tag: string;
  city: string;
  is_open: boolean;
  price_band: number;
  etaMinutes: number | null;
  distanceKm: number | null;
  minPricePaise: number | null;
  maxPricePaise: number | null;
}
export interface CartItem {
  item: MenuItem;
  quantity: number;
  lineTotalPaise: number;
}
export interface CartQuote {
  id: string;
  version: number;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  subtotalPaise: number;
  foodTaxPaise: number;
  deliveryTaxPaise: number;
  taxPaise: number;
  deliveryFeePaise: number | null;
  totalPaise: number | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  travelMinutes: number | null;
  prepMinutes: number | null;
  checkoutReady: boolean;
  issues: string[];
  quoteToken: string;
  policy: {
    version: string;
    taxBps: number;
    deliveryTaxBps: number;
    baseDeliveryPaise: number;
    includedKm: number;
    perKmPaise: number;
  };
}
