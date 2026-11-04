import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, 'URL tệp đính kèm là bắt buộc'],
    },
    name: {
      type: String,
      trim: true,
      default: 'attachment',
    },
    size: {
      type: Number, // Kích thước theo byte
      default: 0,
    },
    mimeType: {
      type: String,
      default: 'application/octet-stream',
    },
  },
  { _id: false }
);

const reactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    emoji: {
      type: String,
      required: true,
      trim: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const readReceiptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    readAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: [true, 'conversationId là bắt buộc'],
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'senderId là bắt buộc'],
      index: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: [5000, 'Nội dung tin nhắn tối đa 5000 ký tự'],
      default: '',
    },
    type: {
      type: String,
      enum: {
        values: ['text', 'image', 'file'],
        message: 'Loại tin nhắn phải là text, image hoặc file',
      },
      default: 'text',
      required: true,
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    readBy: {
      type: [readReceiptSchema],
      default: [],
    },
    editedAt: {
      type: Date,
      default: null,
    },
    deletedForEveryoneAt: {
      type: Date,
      default: null,
    },
    // Khóa định danh tạm thời từ phía client phục vụ chống lưu trùng khi client retry
    clientTempId: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: function (doc, ret) {
        // Nếu đã xóa đối với mọi người, ẩn nội dung thực
        if (ret.deletedForEveryoneAt) {
          ret.content = 'Tin nhắn này đã bị xóa';
          ret.attachments = [];
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Index phục vụ truy vấn lịch sử tin nhắn phân trang cursor (sắp xếp giảm dần theo thời gian tạo)
messageSchema.index({ conversationId: 1, createdAt: -1 });

// Index hỗ trợ cơ chế chống lưu trùng lặp khi client retry tin nhắn
messageSchema.index(
  { conversationId: 1, senderId: 1, clientTempId: 1 },
  { partialFilterExpression: { clientTempId: { $type: 'string' } } }
);

// Index hỗ trợ kiểm tra trạng thái đã đọc và đếm tin nhắn chưa đọc
messageSchema.index({ conversationId: 1, 'readBy.userId': 1 });

export const Message = mongoose.model('Message', messageSchema);
