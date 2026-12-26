import mongoose from 'mongoose';
import { PAYMENT_RECORD_STATUS, PAYMENT_RECORD_STATUS_VALUES } from './payment.constants.js';

const paymentSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    providerEventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 255,
    },
    provider: {
      type: String,
      default: 'MOCK_GATEWAY',
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [0, 'Payment amount must be non-negative'],
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: {
        values: PAYMENT_RECORD_STATUS_VALUES,
        message: `Payment status must be one of: ${PAYMENT_RECORD_STATUS_VALUES.join(', ')}`,
      },
      required: true,
      index: true,
    },
    rawEventType: {
      type: String,
      required: true,
      trim: true,
    },
    processedAt: {
      type: Date,
      default: Date.now,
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

paymentSchema.index({ orderId: 1, createdAt: -1 });
paymentSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: PAYMENT_RECORD_STATUS.SUCCEEDED },
  }
);

export const Payment = mongoose.models.Payment ?? mongoose.model('Payment', paymentSchema);
export { paymentSchema };
