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
    // Cấu hình chống spam tin nhắn
    spamMaxMessages: {
      type: Number,
      default: 10,
      min: 3,
      max: 200,
    },
    spamWindowSeconds: {
      type: Number,
      default: 10,
      min: 3,
      max: 120,
    },
    spamCooldownSeconds: {
      type: Number,
      default: 30,
      min: 5,
      max: 300,
    },
    spamTempRestrictMinutes: {
      type: Number,
      default: 5,
      min: 1,
      max: 120,
    },
    spamTempSuspendMinutes: {
      type: Number,
      default: 60,
      min: 5,
      max: 1440,
    },
    spamPermanentLockThreshold: {
      type: Number,
      default: 4,
      min: 2,
      max: 20,
    },
    spamViolationDecayHours: {
      type: Number,
      default: 24,
      min: 1,
      max: 168,
    },
    spamRepeatContentThreshold: {
      type: Number,
      default: 4,
      min: 2,
      max: 20,
    },
    spamBroadcastTargetsThreshold: {
      type: Number,
      default: 4,
      min: 2,
      max: 20,
    },
    trustedTesterMaxBurstPer10s: {
      type: Number,
      default: 120,
      min: 20,
      max: 1000,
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
