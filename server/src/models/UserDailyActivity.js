import mongoose from 'mongoose';

const userDailyActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    dateKey: {
      type: String, // YYYY-MM-DD theo múi giờ Asia/Ho_Chi_Minh
      required: true,
      index: true,
    },
    visitCount: {
      type: Number,
      default: 0,
      min: 0,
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
    lastOnlineCreditAt: {
      type: Date,
      default: null,
    },
    lastActiveCreditAt: {
      type: Date,
      default: null,
    },
    lastVisitAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

userDailyActivitySchema.index({ userId: 1, dateKey: 1 }, { unique: true });
userDailyActivitySchema.index({ updatedAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 }); // Giữ dữ liệu 180 ngày

export const UserDailyActivity = mongoose.model('UserDailyActivity', userDailyActivitySchema);
