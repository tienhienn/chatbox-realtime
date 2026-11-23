import mongoose from 'mongoose';

const groupInvitationSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    inviterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    inviteeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled', 'expired'],
      default: 'pending',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 30 * 24 * 3600, // Tự dọn lời mời cũ sau 30 ngày
    },
  },
  { timestamps: false }
);

// Chống tạo trùng lời mời đang pending cho cùng (nhóm, người được mời) ở tầng Database
groupInvitationSchema.index(
  { conversationId: 1, inviteeId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
  }
);

export const GroupInvitation = mongoose.model('GroupInvitation', groupInvitationSchema);
