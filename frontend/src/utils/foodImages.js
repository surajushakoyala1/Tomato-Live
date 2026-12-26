export const FALLBACK_FOOD_IMAGE = '/images/hero-feast.webp';

const RESTAURANT_IMAGE_RULES = [
  { pattern: /biryani|deccan|spice|hyderabad|tandoor|kebab|curry|masala/i, src: '/images/rest-biryani.webp' },
  { pattern: /pizza|napoli|woodfire|italian|pasta|margherita|bakery/i, src: '/images/rest-pizza.webp' },
  { pattern: /udupi|dosa|idli|south|tiffin|breakfast|morning/i, src: '/images/rest-dosa.webp' },
  { pattern: /wok|lantern|asian|chinese|noodle|momo|ramen|thai|sushi/i, src: '/images/rest-asian.webp' },
  { pattern: /green|bowl|wrap|salad|healthy|fresh|quinoa|protein/i, src: '/images/rest-bowl.webp' },
];

const MENU_IMAGE_RULES = [
  { pattern: /biryani|haleem|pulao|tikka|kebab/i, src: '/images/rest-biryani.webp' },
  { pattern: /pizza|margherita|garlic bread|breadstick/i, src: '/images/rest-pizza.webp' },
  { pattern: /pasta|penne|arrabbiata|spaghetti|tiramisu/i, src: '/images/food-pasta.webp' },
  { pattern: /dosa|idli|vada|uttapam|upma|sambar/i, src: '/images/rest-dosa.webp' },
  { pattern: /noodle|hakka|fried rice|manchurian|momo|dimsum|wok/i, src: '/images/rest-asian.webp' },
  { pattern: /wrap|roll|sandwich|burger/i, src: '/images/food-wrap.webp' },
  { pattern: /bowl|salad|quinoa|paneer protein/i, src: '/images/rest-bowl.webp' },
  { pattern: /chai|tea|coffee|smoothie|lassi|juice|drink/i, src: '/images/food-chai.webp' },
];

const GALLERY_POOL = [
  '/images/rest-biryani.webp',
  '/images/rest-pizza.webp',
  '/images/rest-dosa.webp',
  '/images/rest-asian.webp',
  '/images/rest-bowl.webp',
];

export function getRestaurantImage(name = '', index = 0) {
  const match = RESTAURANT_IMAGE_RULES.find((rule) => rule.pattern.test(name));
  if (match) return match.src;
  return GALLERY_POOL[Math.abs(Number(index) || 0) % GALLERY_POOL.length] || FALLBACK_FOOD_IMAGE;
}

export function getMenuItemImage(itemName = '', restaurantName = '') {
  const itemMatch = MENU_IMAGE_RULES.find((rule) => rule.pattern.test(itemName));
  if (itemMatch) return itemMatch.src;
  return getRestaurantImage(restaurantName);
}

export function getCuisineTag(restaurantName = '') {
  if (/biryani|deccan|spice/i.test(restaurantName)) return 'Hyderabadi • Biryani';
  if (/pizza|napoli|woodfire/i.test(restaurantName)) return 'Wood-Fired • Italian';
  if (/udupi|dosa|morning/i.test(restaurantName)) return 'South Indian • Tiffin';
  if (/wok|lantern|asian/i.test(restaurantName)) return 'Pan-Asian • Noodles';
  if (/green|bowl|wrap/i.test(restaurantName)) return 'Healthy Bowls • Wraps';
  return 'Fresh Local Kitchen';
}
