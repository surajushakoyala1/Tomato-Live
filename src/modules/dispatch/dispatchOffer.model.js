import mongoose from 'mongoose';
import { OFFER_STATUS, OFFER_STATUS_VALUES } from './dispatch.constants.js';

const dispatchOfferSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: {
        values: OFFER_STATUS_VALUES,
        message: `Offer status must be one of: ${OFFER_STATUS_VALUES.join(', ')}`,
      },
      default: OFFER_STATUS.PENDING,
      required: true,
    },
    distanceKm: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    attempt: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    searchRadiusKm: {
      type: Number,
      required: true,
      min: 0,
    },
    offeredAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        return ret;
      },
    },
  }
);

// Prevent offering the same order to the same rider more than once.
dispatchOfferSchema.index({ orderId: 1, riderId: 1 }, { unique: true });

// Database-level invariant: at most ONE ACCEPTED offer per order.
dispatchOfferSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: OFFER_STATUS.ACCEPTED },
    name: 'uniq_accepted_offer_per_order',
  }
);

// Database-level invariant: at most ONE PENDING offer per order at a time.
dispatchOfferSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: OFFER_STATUS.PENDING },
    name: 'uniq_pending_offer_per_order',
  }
);

// Fast lookup for GET /api/riders/:id/offers
dispatchOfferSchema.index({ riderId: 1, status: 1, expiresAt: 1 });

// Fast lookup for expiry recovery sweeps
dispatchOfferSchema.index({ status: 1, expiresAt: 1 });

export const DispatchOffer =
  mongoose.models.DispatchOffer ?? mongoose.model('DispatchOffer', dispatchOfferSchema);
export { dispatchOfferSchema };
