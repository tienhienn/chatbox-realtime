import mongoose from 'mongoose';

const userActivitySessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sessionKey: {
      type: String,
      required: true,
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    lastHeartbeatAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lastOnlineTickAt: {
      type: Date,
      default: Date.now,
    },
    lastActiveTickAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    isActiveSession: {
      type: Boolean,
      default: true,
      index: true,
    },
    onlineSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    activeSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 90 * 24 * 3600, // Tự động dọn phiên cũ sau 90 ngày
    },
  },
  {
    timestamps: false,
  }
);

userActivitySessionSchema.index({ userId: 1, sessionKey: 1 }, { unique: true });

export const UserActivitySession = mongoose.model('UserActivitySession', userActivitySessionSchema);
