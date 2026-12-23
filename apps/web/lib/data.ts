// Formatting and decorative image helpers only. Catalog records live in PostgreSQL.
export const photo = (id: string, width = 800) => `/food/${id}.jpg?w=${width}`;
export const money = (value: number) =>
  `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
