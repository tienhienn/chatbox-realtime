import mongoose from 'mongoose';

const friendshipSchema = new mongoose.Schema(
  {
    userA: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    userB: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Canonical pairKey luôn sắp xếp min(userA, userB) + ':' + max(userA, userB) để đảm bảo tính duy nhất tuyệt đối
    pairKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    // Mảng 2 user IDs để truy vấn nhanh bạn bè của một user qua { users: userId }
    users: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    establishedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

friendshipSchema.pre('validate', function (next) {
  if (this.userA && this.userB) {
    const sorted = [this.userA.toString(), this.userB.toString()].sort();
    this.userA = new mongoose.Types.ObjectId(sorted[0]);
    this.userB = new mongoose.Types.ObjectId(sorted[1]);
    this.pairKey = `${sorted[0]}:${sorted[1]}`;
    this.users = [this.userA, this.userB];
  }
  next();
});

friendshipSchema.index({ users: 1 });

/**
 * Kiểm tra xem 2 user có phải là bạn bè hay không
 */
export async function areFriends(userAId, userBId) {
  if (!userAId || !userBId) return false;
  const sorted = [userAId.toString(), userBId.toString()].sort();
  const pairKey = `${sorted[0]}:${sorted[1]}`;
  const exists = await mongoose.model('Friendship').exists({ pairKey });
  return Boolean(exists);
}

export const Friendship = mongoose.model('Friendship', friendshipSchema);

