import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type OrderLineJson = {
  ingredientId: number;
  name: string;
  lastWeekKg: number;
  wasteRate: number;
  nextKg: number;
  savedKg: number;
  /** "kg" or "L"; missing on orders made before units existed */
  unit?: string;
  /** why the amount changed, from the monthly prediction */
  reasons?: string[];
};

export const restaurants = pgTable("restaurants", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  targetWasteRate: real("target_waste_rate").notNull().default(0.1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  /** WhatsApp number orders are sent to; optional */
  phone: text("phone"),
});

export const ingredients = pgTable("ingredients", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  aliases: text("aliases").array().notNull().default([]),
  category: text("category").notNull(),
  pricePerKg: real("price_per_kg").notNull(),
  packSizeKg: real("pack_size_kg").notNull(),
  /** "kg" or "L": quantities are stored in this unit (1 L of milk counts as 1 kg in waste maths) */
  unit: text("unit").notNull().default("kg"),
  /** days after delivery until it's ready to use (an avocado arrives hard: 3) */
  ripeAfterDays: real("ripe_after_days").notNull().default(0),
  /** days it stays good once ripe, before it goes in the bin */
  keepsDays: real("keeps_days").notNull().default(7),
});

export const deliveries = pgTable("deliveries", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  ingredientId: integer("ingredient_id").notNull().references(() => ingredients.id, { onDelete: "cascade" }),
  kg: real("kg").notNull(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull(),
  source: text("source", { enum: ["seed", "manual", "order", "import"] }).notNull(),
});

export const wasteLogs = pgTable("waste_logs", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  ingredientId: integer("ingredient_id").references(() => ingredients.id, { onDelete: "set null" }),
  label: text("label").notNull(),
  kg: real("kg").notNull(),
  cost: real("cost").notNull(),
  confidence: real("confidence"),
  source: text("source", { enum: ["vision", "manual"] }).notNull(),
  predictedLabel: text("predicted_label"),
  predictedKg: real("predicted_kg"),
  corrected: boolean("corrected").notNull().default(false),
  /** gone off before use (brown, mouldy): points at rotation, not over-ordering */
  spoiled: boolean("spoiled").notNull().default(false),
  thumbnail: text("thumbnail"),
  loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  weekStart: timestamp("week_start", { withTimezone: true }).notNull(),
  lines: jsonb("lines").$type<OrderLineJson[]>().notNull(),
  status: text("status", { enum: ["draft", "accepted"] }).notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** An order line read from a message; same shape as an import line. ingredientId null = a new product. */
export type ChatLineJson = {
  date: string;
  name: string;
  kg: number;
  unit: "kg" | "L";
  ingredientId: number | null;
  isNew: boolean;
  pricePerUnit: number | null;
  category: string;
};

/** The distributor's WhatsApp chat with the shop's number, both ways, and the orders read from it. */
export const whatsappMessages = pgTable("whatsapp_messages", {
  id: serial("id").primaryKey(),
  restaurantId: integer("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  /** Meta's message id; Meta retries webhooks, so the same message can arrive twice */
  waId: text("wa_id").notNull().unique(),
  direction: text("direction", { enum: ["in", "out"] }).notNull().default("in"),
  /** the other side's number, digits only */
  phone: text("phone").notNull(),
  supplierId: integer("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  lines: jsonb("lines").$type<ChatLineJson[]>().notNull().default([]),
  /** in: reading → pending (has order lines) | nothing | failed → saved | dismissed. out: sent */
  status: text("status", { enum: ["reading", "pending", "nothing", "failed", "saved", "dismissed", "sent"] }).notNull().default("reading"),
});

export type Restaurant = typeof restaurants.$inferSelect;
export type Ingredient = typeof ingredients.$inferSelect;
export type Supplier = typeof suppliers.$inferSelect;
export type WasteLog = typeof wasteLogs.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type WhatsappMessage = typeof whatsappMessages.$inferSelect;
