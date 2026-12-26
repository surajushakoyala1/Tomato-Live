import mongoose from 'mongoose';
import { IDEMPOTENCY_STATUS, IDEMPOTENCY_TTL_SECONDS } from './order.constants.js';

const idempotencyRecordSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    requestHash: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(IDEMPOTENCY_STATUS),
      default: IDEMPOTENCY_STATUS.IN_PROGRESS,
      required: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    responseStatus: {
      type: Number,
      default: null,
    },
    responseBody: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: IDEMPOTENCY_TTL_SECONDS,
    },
  },
  {
    versionKey: false,
  }
);

idempotencyRecordSchema.index({ customerId: 1, key: 1 }, { unique: true });

export const IdempotencyRecord =
  mongoose.models.IdempotencyRecord ?? mongoose.model('IdempotencyRecord', idempotencyRecordSchema);
export { idempotencyRecordSchema };
