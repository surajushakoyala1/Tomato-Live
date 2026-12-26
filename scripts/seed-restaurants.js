/**
 * Development-only seed script for sample restaurants and menus.
 * Strictly refuses to run when NODE_ENV === 'production'. Never auto-runs on server start.
 */
import crypto from 'node:crypto';
import { loadEnv } from '../src/config/env.js';
import { connectMongo, disconnectMongo } from '../src/config/db.js';
import { logger } from '../src/config/logger.js';
import { User } from '../src/modules/auth/user.model.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { Restaurant } from '../src/modules/restaurants/restaurant.model.js';

const SEED_OWNER_EMAIL = 'seed-restaurant-owner@tomatolive.dev';

function parseOwnerEmailArg() {
  const flag = process.argv.find((arg) => arg.startsWith('--owner-email='));
  return flag ? flag.slice('--owner-email='.length).trim().toLowerCase() : null;
}

const SAMPLE_RESTAURANTS = [
  {
    name: 'Deccan Spice House',
    location: { type: 'Point', coordinates: [78.3991, 17.4932] },
    menu: [
      {
        itemId: 'dsh_biryani_chicken',
        name: 'Hyderabadi Chicken Dum Biryani',
        price: 299,
        isAvailable: true,
      },
      { itemId: 'dsh_biryani_veg', name: 'Paneer Zafrani Biryani', price: 249, isAvailable: true },
      { itemId: 'dsh_kebabs', name: 'Smoked Chicken Tikka', price: 220, isAvailable: true },
      { itemId: 'dsh_haleem', name: 'Shahi Haleem Bowl', price: 260, isAvailable: false },
      { itemId: 'dsh_chai', name: 'Irani Dum Chai', price: 45, isAvailable: true },
    ],
  },
  {
    name: 'Napoli Woodfire Pizzeria',
    location: { type: 'Point', coordinates: [78.4015, 17.4948] },
    menu: [
      { itemId: 'nwp_margherita', name: 'Classic Margherita (10")', price: 279, isAvailable: true },
      {
        itemId: 'nwp_pepperoni',
        name: 'Fiery Peri-Peri Chicken Pizza',
        price: 369,
        isAvailable: true,
      },
      {
        itemId: 'nwp_garlic_bread',
        name: 'Cheesy Garlic Breadsticks',
        price: 149,
        isAvailable: true,
      },
      { itemId: 'nwp_pasta', name: 'Arrabbiata Penne Pasta', price: 259, isAvailable: true },
      { itemId: 'nwp_tiramisu', name: 'Classic Tiramisu Cup', price: 189, isAvailable: true },
    ],
  },
  {
    name: 'Udupi Morning Kitchen',
    location: { type: 'Point', coordinates: [78.3968, 17.4919] },
    menu: [
      { itemId: 'umk_masala_dosa', name: 'Ghee Roast Masala Dosa', price: 110, isAvailable: true },
      { itemId: 'umk_idli_vada', name: 'Idli Vada Combo (2+1)', price: 90, isAvailable: true },
      { itemId: 'umk_uttapam', name: 'Onion Tomato Uttapam', price: 120, isAvailable: true },
      { itemId: 'umk_upma', name: 'Rava Kesari & Upma', price: 100, isAvailable: true },
      { itemId: 'umk_coffee', name: 'South Indian Filter Coffee', price: 50, isAvailable: true },
    ],
  },
  {
    name: 'Wok & Lantern Express',
    location: { type: 'Point', coordinates: [78.4024, 17.4906] },
    menu: [
      {
        itemId: 'wle_hakka_veg',
        name: 'Burnt Garlic Veg Hakka Noodles',
        price: 199,
        isAvailable: true,
      },
      {
        itemId: 'wle_fried_rice',
        name: 'Schezwan Chicken Fried Rice',
        price: 239,
        isAvailable: true,
      },
      { itemId: 'wle_manchurian', name: 'Crispy Veg Manchurian', price: 179, isAvailable: true },
      {
        itemId: 'wle_dimsum',
        name: 'Steamed Chicken Momos (8 pcs)',
        price: 189,
        isAvailable: true,
      },
      { itemId: 'wle_iced_tea', name: 'Peach Lemon Iced Tea', price: 89, isAvailable: true },
    ],
  },
  {
    name: 'Green Bowl & Wraps',
    location: { type: 'Point', coordinates: [78.3975, 17.4961] },
    menu: [
      {
        itemId: 'gbw_paneer_bowl',
        name: 'Grilled Paneer Protein Bowl',
        price: 269,
        isAvailable: true,
      },
      { itemId: 'gbw_chicken_wrap', name: 'Chipotle Chicken Wrap', price: 219, isAvailable: true },
      {
        itemId: 'gbw_quinoa_salad',
        name: 'Mediterranean Quinoa Salad',
        price: 249,
        isAvailable: true,
      },
      { itemId: 'gbw_smoothie', name: 'Berry Banana Oat Smoothie', price: 159, isAvailable: true },
    ],
  },
];

async function run() {
  const env = loadEnv();

  if (env.NODE_ENV === 'production') {
    logger.error('Refusing to run development seed script in production (NODE_ENV=production)');
    process.exitCode = 1;
    return;
  }

  await connectMongo(env.MONGODB_URI);

  try {
    const requestedOwnerEmail = parseOwnerEmailArg();
    let owner = null;

    if (requestedOwnerEmail) {
      owner = await User.findOne({ email: requestedOwnerEmail });
      if (!owner) {
        logger.error(
          { email: requestedOwnerEmail },
          'Specified --owner-email account does not exist; register it with role RESTAURANT first'
        );
        process.exitCode = 1;
        return;
      }
      if (owner.role !== ROLES.RESTAURANT) {
        logger.error(
          { email: requestedOwnerEmail, role: owner.role },
          'Specified --owner-email user must have role RESTAURANT'
        );
        process.exitCode = 1;
        return;
      }
    } else {
      owner = await User.findOne({ email: SEED_OWNER_EMAIL });
      if (!owner) {
        const randomPassword = `DevSeed!${crypto.randomBytes(12).toString('hex')}`;
        owner = await User.create({
          name: 'Tomato Live Dev Kitchens',
          email: SEED_OWNER_EMAIL,
          password: randomPassword,
          role: ROLES.RESTAURANT,
        });
      }
    }

    const results = [];
    for (const sample of SAMPLE_RESTAURANTS) {
      const doc = await Restaurant.findOneAndUpdate(
        { ownerId: owner._id, name: sample.name },
        {
          $set: {
            isActive: true,
            location: sample.location,
            menu: sample.menu,
          },
          $setOnInsert: {
            ownerId: owner._id,
            name: sample.name,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      results.push({ id: doc._id.toString(), name: doc.name, items: doc.menu.length });
    }

    logger.info(
      {
        ownerEmail: owner.email,
        count: results.length,
        restaurants: results,
      },
      'Seeded development restaurants'
    );
  } finally {
    await disconnectMongo();
  }
}

run().catch((err) => {
  logger.fatal({ err }, 'Restaurant seed script failed');
  process.exit(1);
});
