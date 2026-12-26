import mongoose from 'mongoose';
import { WEBHOOK_PROCESSING_STATUS } from './payment.constants.js';

const webhookEventSchema = new mongoose.Schema(
  {
    providerEventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 255,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    orderId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    signatureTimestamp: {
      type: Number,
      required: true,
    },
    payloadHash: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(WEBHOOK_PROCESSING_STATUS),
      default: WEBHOOK_PROCESSING_STATUS.PROCESSING,
      required: true,
      index: true,
    },
    processedAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const WebhookEvent =
  mongoose.models.WebhookEvent ?? mongoose.model('WebhookEvent', webhookEventSchema);
export { webhookEventSchema };
