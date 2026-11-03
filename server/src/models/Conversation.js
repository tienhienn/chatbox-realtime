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
    // Khóa duy nhất cho hội thoại 1-1 nhằm chống tạo trùng cặp user ở tầng Database
    privateKey: {
      type: String,
      sparse: true,
      index: {
        unique: true,
        partialFilterExpression: { type: 'private', privateKey: { $type: 'string' } },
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

export const Conversation = mongoose.model('Conversation', conversationSchema);

