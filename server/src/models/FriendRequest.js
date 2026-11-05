import mongoose from 'mongoose';

const friendRequestSchema = new mongoose.Schema(
  {
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Đảm bảo chỉ tồn tại duy nhất 1 lời mời đang ở trạng thái 'pending' giữa cùng 1 cặp requester -> recipient
friendRequestSchema.index(
  { requesterId: 1, recipientId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
  }
);

friendRequestSchema.index({ recipientId: 1, status: 1 });
friendRequestSchema.index({ requesterId: 1, status: 1 });

export const FriendRequest = mongoose.model('FriendRequest', friendRequestSchema);

