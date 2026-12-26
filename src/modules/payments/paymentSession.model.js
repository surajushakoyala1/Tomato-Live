import mongoose from 'mongoose';
import {
  PAYMENT_PROVIDERS,
  PAYMENT_SESSION_STATUS,
  PAYMENT_SESSION_STATUS_VALUES,
} from './payment.constants.js';

const paymentSessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 120,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      default: PAYMENT_PROVIDERS.MOCK_GATEWAY,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [0, 'Payment session amount must be non-negative'],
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
        values: PAYMENT_SESSION_STATUS_VALUES,
        message: `Payment session status must be one of: ${PAYMENT_SESSION_STATUS_VALUES.join(', ')}`,
      },
      default: PAYMENT_SESSION_STATUS.CREATED,
      required: true,
      index: true,
    },
    providerEventId: {
      type: String,
      default: null,
      trim: true,
      maxlength: 255,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    completedAt: {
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

paymentSessionSchema.index({ orderId: 1, status: 1, createdAt: -1 });
paymentSessionSchema.index(
  { providerEventId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerEventId: { $type: 'string' } },
  }
);

export const PaymentSession =
  mongoose.models.PaymentSession ?? mongoose.model('PaymentSession', paymentSessionSchema);
export { paymentSessionSchema };
