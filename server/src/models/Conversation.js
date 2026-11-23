import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: {
        values: ['private', 'group'],
        message: 'Loại hội thoại phải là private hoặc group',
      },
      default: 'private',
      required: true,
      index: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: [100, 'Tên nhóm tối đa 100 ký tự'],
      default: '',
    },
    avatarUrl: {
      type: String,
      default: '',
    },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    admins: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    allowMemberInvite: {
      type: Boolean,
      default: true,
    },
    inviteCode: {
      type: String,
      trim: true,
      default: undefined,
    },
    inviteCodeCreatedAt: {
      type: Date,
      default: null,
    },
    inviteCodeCreatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    mutedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    lastMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Khóa chống tạo trùng khi client gửi lặp yêu cầu tạo nhóm (Idempotency key)
    clientRequestId: {
      type: String,
      trim: true,
      default: undefined,
    },
    // Khóa duy nhất cho hội thoại 1-1 nhằm chống tạo trùng cặp user ở tầng Database
    privateKey: {
      type: String,
      sparse: true,
      index: {
        unique: true,
        partialFilterExpression: { type: 'private', privateKey: { $type: 'string' } },
      },
    },
    // Lưu vết xóa/ẩn cuộc trò chuyện theo từng người dùng (Delete conversation for me)
    clearedBy: [
      {
        userId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          required: true,
        },
        clearedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    // Trạng thái yêu cầu tin nhắn ("Tin nhắn chờ" - Message Request) cho hội thoại 1-1
    messageRequest: {
      status: {
        type: String,
        enum: ['none', 'pending', 'accepted', 'rejected'],
        default: 'none',
        index: true,
      },
      requesterId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      recipientId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      acceptedAt: {
        type: Date,
        default: null,
      },
      rejectedAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: function (doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Tự động tính toán privateKey nếu là hội thoại 1-1
conversationSchema.pre('validate', function () {
  if (this.type === 'private' && Array.isArray(this.members) && this.members.length === 2) {
    const sortedIds = this.members.map((id) => id.toString()).sort();
    this.privateKey = `${sortedIds[0]}:${sortedIds[1]}`;
  } else {
    this.privateKey = undefined;
  }
});

// Index phục vụ lấy danh sách hội thoại của một user xếp theo tin nhắn mới nhất
conversationSchema.index({ members: 1, lastMessageAt: -1, updatedAt: -1 });

// Index phục vụ lọc trạng thái xóa cuộc trò chuyện ở phía cá nhân
conversationSchema.index({ 'clearedBy.userId': 1 });

// Index duy nhất thưa cho mã mời tham gia nhóm
conversationSchema.index({ inviteCode: 1 }, { unique: true, sparse: true });

// Index chống tạo trùng nhóm khi client gửi cùng một clientRequestId
conversationSchema.index(
  { createdBy: 1, clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      type: 'group',
      clientRequestId: { $type: 'string' },
    },
  }
);

export const Conversation = mongoose.model('Conversation', conversationSchema);
