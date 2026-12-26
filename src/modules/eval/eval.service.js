import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { BCRYPT_SALT_ROUNDS, ROLES } from '../auth/auth.constants.js';
import { User } from '../auth/user.model.js';
import { signAccessToken } from '../auth/auth.service.js';
import { Restaurant } from '../restaurants/restaurant.model.js';
import { RiderProfile } from '../riders/riderProfile.model.js';
import { riderLocationService as defaultRiderLocationService } from '../riders/riderLocation.service.js';
import { logger } from '../../config/logger.js';

function offsetCoord(base, index, step = 0.0008, spread = 10) {
  const row = Math.floor(index / spread) - spread / 2;
  const col = (index % spread) - spread / 2;
  return {
    lat: Math.round((base.lat + row * step) * 1_000_000) / 1_000_000,
    lng: Math.round((base.lng + col * step) * 1_000_000) / 1_000_000,
  };
}

export function createEvalService({
  UserModel = User,
  RestaurantModel = Restaurant,
  RiderProfileModel = RiderProfile,
  locationService = defaultRiderLocationService,
  tokenSigner = signAccessToken,
} = {}) {
  async function createActors({
    riders: riderCount,
    restaurants: restaurantCount,
    customers: customerCount,
    near,
    rider_capacity: riderCapacity = 2,
  }) {
    const batchId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const sharedPasswordHash = await bcrypt.hash(
      `Eval!${crypto.randomBytes(12).toString('hex')}`,
      BCRYPT_SALT_ROUNDS
    );

    const riderDocs = Array.from({ length: riderCount }, (_, i) => ({
      name: `Eval Rider ${i + 1}`,
      email: `eval-rider-${batchId}-${i + 1}@tomato-live.eval`,
      password: sharedPasswordHash,
      role: ROLES.RIDER,
    }));

    const restaurantOwnerDocs = Array.from({ length: restaurantCount }, (_, i) => ({
      name: `Eval Restaurant Owner ${i + 1}`,
      email: `eval-restaurant-${batchId}-${i + 1}@tomato-live.eval`,
      password: sharedPasswordHash,
      role: ROLES.RESTAURANT,
    }));

    const customerDocs = Array.from({ length: customerCount }, (_, i) => ({
      name: `Eval Customer ${i + 1}`,
      email: `eval-customer-${batchId}-${i + 1}@tomato-live.eval`,
      password: sharedPasswordHash,
      role: ROLES.CUSTOMER,
    }));

    // Bulk insert users (passwords are already bcrypt-hashed; avoids N sequential hash rounds).
    const [createdRiders, createdOwners, createdCustomers] = await Promise.all([
      riderDocs.length ? UserModel.insertMany(riderDocs) : [],
      restaurantOwnerDocs.length ? UserModel.insertMany(restaurantOwnerDocs) : [],
      customerDocs.length ? UserModel.insertMany(customerDocs) : [],
    ]);

    // Create durable RiderProfile capacity records.
    if (createdRiders.length) {
      await RiderProfileModel.insertMany(
        createdRiders.map((rider) => ({
          userId: rider._id ?? rider.id,
          capacity: riderCapacity,
          activeOrders: 0,
          isAvailable: true,
        }))
      );
    }

    // Seed initial rider GPS positions near requested coordinates so dispatch finds them online.
    await Promise.all(
      createdRiders.map((rider, i) => {
        const coords = offsetCoord(near, i, 0.0008, Math.max(1, Math.ceil(Math.sqrt(riderCount))));
        return locationService
          .updateLocation({
            riderId: String(rider._id ?? rider.id),
            lat: coords.lat,
            lng: coords.lng,
            heading: (i * 30) % 360,
            speed: 20,
          })
          .catch((err) => {
            logger.warn(
              { err, riderId: String(rider._id ?? rider.id) },
              'Failed seeding initial eval rider location'
            );
          });
      })
    );

    // Create Restaurant documents linked to each restaurant owner user with active sample menus.
    let createdRestaurants = [];
    if (createdOwners.length) {
      createdRestaurants = await RestaurantModel.insertMany(
        createdOwners.map((owner, i) => {
          const coords = offsetCoord(
            near,
            i,
            0.001,
            Math.max(1, Math.ceil(Math.sqrt(restaurantCount)))
          );
          return {
            ownerId: owner._id ?? owner.id,
            name: `Eval Restaurant ${i + 1}`,
            isActive: true,
            location: {
              type: 'Point',
              coordinates: [coords.lng, coords.lat],
            },
            menu: [
              { itemId: 'item_1', name: 'Signature Biryani', price: 250, isAvailable: true },
              { itemId: 'item_2', name: 'Masala Chai', price: 50, isAvailable: true },
              { itemId: 'item_3', name: 'Paneer Combo', price: 320, isAvailable: true },
            ],
          };
        })
      );
    }

    logger.info(
      {
        batchId,
        riders: createdRiders.length,
        restaurants: createdRestaurants.length,
        customers: createdCustomers.length,
        riderCapacity,
      },
      'Provisioned evaluation actors'
    );

    // Strict assessment response contract — no extra fields.
    return {
      riders: createdRiders.map((rider) => ({
        id: String(rider._id ?? rider.id),
        token: tokenSigner(rider),
        capacity: riderCapacity,
      })),
      restaurants: createdRestaurants.map((restaurant, i) => ({
        id: String(restaurant._id ?? restaurant.id),
        token: tokenSigner(createdOwners[i]),
      })),
      customers: createdCustomers.map((customer) => ({
        id: String(customer._id ?? customer.id),
        token: tokenSigner(customer),
      })),
    };
  }

  return {
    createActors,
  };
}

export const evalService = createEvalService();
