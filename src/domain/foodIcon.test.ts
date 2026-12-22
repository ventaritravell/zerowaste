import { describe, expect, it } from "vitest";
import { foodIcon, foodPicture } from "./foodIcon";

describe("food icons", () => {
  it("matches every demo product to its own picture", () => {
    const want: Record<string, string> = {
      Bananas: "banana",
      Strawberries: "strawberry",
      Mango: "mango",
      Pineapple: "pineapple",
      Blueberries: "blueberries",
      Oranges: "tangerine",
      Apples: "red-apple",
      Avocado: "avocado",
      Spinach: "leafy-green",
      "Whole milk": "glass-of-milk",
      "Oat milk": "glass-of-milk",
      "Almond milk": "glass-of-milk",
      "Greek yogurt": "bowl-with-spoon",
    };
    for (const [name, slug] of Object.entries(want)) expect(foodPicture(name), name).toBe(`/food/${slug}.png`);
  });

  it("knows fruits the shop doesn't stock", () => {
    expect(foodIcon("Grapefruit")).toBe("🍊"); // not grapes
    expect(foodIcon("Pink grapefruit peel")).toBe("🍊");
    expect(foodIcon("Clementine")).toBe("🍊");
    expect(foodIcon("Apricot")).toBe("🍑");
    expect(foodIcon("Dragon fruit")).toBe("🍎");
    expect(foodIcon("Passion fruit")).toBe("🍎");
    expect(foodIcon("Grapes")).toBe("🍇");
  });

  it("knows Spanish names and falls back by category", () => {
    expect(foodIcon("Piña")).toBe("🍍");
    expect(foodIcon("Aguacate")).toBe("🥑");
    expect(foodIcon("Mystery dish", "meal")).toBe("🍽️");
    expect(foodIcon("Something")).toBe("🍽️");
  });
});
