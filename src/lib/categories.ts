export const categories = [
  ["produce", "Fruit & vegetables"],
  ["meat", "Meat & seafood"],
  ["dairy", "Dairy & eggs"],
  ["bakery", "Bakery"],
  ["pantry", "Pantry"],
  ["frozen", "Frozen"],
  ["drinks", "Drinks & snacks"],
  ["household", "Household & personal care"],
  ["other", "Other"],
] as const;
export type Category = (typeof categories)[number][0];
export const categoryIds = categories.map(([id]) => id) as [
  Category,
  ...Category[],
];
// English and Malay words. Earlier groups win, so "frozen chicken" is frozen
// and "dish soap" is not mistaken for food.
const words: [Category, string][] = [
  ["frozen", "frozen|beku|ice cream|aiskrim|nugget|nuggets"],
  [
    "household",
    "soap|sabun|detergent|shampoo|syampu|toothpaste|ubat gigi|tissue|tissues|tisu|toilet|bleach|peluntur|sponge|span|diaper|diapers|lampin|trash bag|garbage bag|softener",
  ],
  [
    "pantry",
    "rice|beras|oil|minyak|sugar|gula|salt|garam|flour|tepung|noodle|noodles|mee|mi|bihun|pasta|spaghetti|sauce|sos|kicap|sardine|sardines|sardin|canned|santan|coconut milk|peanut butter|spice|spices|rempah|curry powder|cereal|oats",
  ],
  [
    "drinks",
    "juice|jus|coffee|kopi|tea|teh|water|milo|soda|drink|drinks|minuman|biscuit|biscuits|biskut|chocolate|coklat|chips|kerepek|snack|snacks",
  ],
  [
    "dairy",
    "milk|susu|egg|eggs|telur|cheese|keju|butter|mentega|yogurt|yoghurt|cream",
  ],
  [
    "meat",
    "chicken|ayam|beef|daging|lamb|mutton|kambing|fish|ikan|prawn|prawns|udang|squid|sotong|crab|ketam|sausage|sausages",
  ],
  ["bakery", "bread|roti|bun|buns|cake|kek"],
  [
    "produce",
    "vegetable|vegetables|sayur|fruit|fruits|buah|onion|onions|bawang|garlic|ginger|halia|potato|potatoes|kentang|tomato|tomatoes|carrot|carrots|lobak|chilli|chillies|cili|spinach|bayam|kangkung|cabbage|kobis|cucumber|timun|apple|apples|epal|banana|bananas|pisang|orange|oranges|oren|mango|mangga|lime|limau|tofu|tauhu|tempeh|tempe",
  ],
];
const matchers = words.map(
  ([id, list]) => [id, new RegExp(`\\b(${list})\\b`, "i")] as const,
);
export function guessCategory(name: string): Category {
  return matchers.find(([, pattern]) => pattern.test(name))?.[0] ?? "other";
}
export function groupByCategory<T extends { category?: string }>(items: T[]) {
  const known = new Set<string>(categoryIds);
  return categories
    .map(([id, label]) => ({
      id,
      label,
      items: items.filter(
        (i) => (known.has(i.category ?? "") ? i.category : "other") === id,
      ),
    }))
    .filter((group) => group.items.length);
}
