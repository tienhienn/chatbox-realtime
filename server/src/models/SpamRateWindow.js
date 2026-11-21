import mongoose from 'mongoose';

const spamRateWindowSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    timestamps: {
      type: [Number],
      default: [],
    },
    recentFingerprints: {
      type: [
        {
          _id: false,
          hash: { type: String, required: true },
          convId: { type: String, required: true },
          at: { type: Number, required: true },
        },
      ],
      default: [],
    },
    updatedAt: {
      type: Date,
      default: Date.now,
      expires: 3600, // Tự dọn sau 1 giờ không hoạt động
    },
  },
  {
    timestamps: false,
  }
);

export const SpamRateWindow = mongoose.model('SpamRateWindow', spamRateWindowSchema);
