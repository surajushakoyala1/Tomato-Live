import mongoose from 'mongoose';
import { ORDER_STATUS_VALUES } from './order.constants.js';

const orderEventSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    previousStatus: {
      type: String,
      enum: [...ORDER_STATUS_VALUES, null],
      default: null,
    },
    newStatus: {
      type: String,
      enum: ORDER_STATUS_VALUES,
      required: true,
    },
    actor: {
      id: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },
      role: {
        type: String,
        required: true,
        enum: ['CUSTOMER', 'RESTAURANT', 'RIDER', 'ADMIN', 'SYSTEM'],
      },
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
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

orderEventSchema.index({ orderId: 1, timestamp: 1 });

export const OrderEvent =
  mongoose.models.OrderEvent ?? mongoose.model('OrderEvent', orderEventSchema);
export { orderEventSchema };
