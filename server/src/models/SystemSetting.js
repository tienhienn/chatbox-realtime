import mongoose from 'mongoose';

const systemSettingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'global',
      unique: true,
      index: true,
    },
    callsEnabled: {
      type: Boolean,
      default: true,
    },
    turnEnabled: {
      type: Boolean,
      default: true,
    },
    systemMaxCallMinutes: {
      type: Number,
      default: 60,
      min: 1,
      max: 1440,
    },
    callInitRateLimitCount: {
      type: Number,
      default: 5,
      min: 1,
      max: 100,
    },
    callInitRateLimitWindowMinutes: {
      type: Number,
      default: 10,
      min: 1,
      max: 60,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const SystemSetting = mongoose.model('SystemSetting', systemSettingSchema);
