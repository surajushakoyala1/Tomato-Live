import mongoose from 'mongoose';
import { DEFAULT_RIDER_CAPACITY } from '../dispatch/dispatch.constants.js';

const riderProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    capacity: {
      type: Number,
      required: true,
      default: DEFAULT_RIDER_CAPACITY,
      min: [1, 'Rider capacity must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'Rider capacity must be an integer',
      },
    },
    activeOrders: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Active orders cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Active orders must be an integer',
      },
    },
    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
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

export const RiderProfile =
  mongoose.models.RiderProfile ?? mongoose.model('RiderProfile', riderProfileSchema);
export { riderProfileSchema };
