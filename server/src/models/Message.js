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
    storage: {
      type: String,
      enum: ['local', 'cloudinary'],
      default: 'local',
    },
    publicId: {
      type: String,
      default: null,
    },
    resourceType: {
      type: String,
      enum: ['image', 'raw', 'video', 'auto'],
      default: 'auto',
    },
    deliveryType: {
      type: String,
      enum: ['upload', 'authenticated', 'private'],
      default: 'upload',
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    waveform: {
      type: [Number],
      default: undefined,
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

const callMetadataSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      trim: true,
    },
    callerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
    },
    callType: {
      type: String,
      enum: ['audio', 'video'],
      default: 'audio',
    },
    isGroupCall: {
      type: Boolean,
      default: false,
    },
    callMode: {
      type: String,
      enum: ['direct', 'group'],
      default: 'direct',
    },
    status: {
      type: String,
      enum: ['completed', 'missed', 'rejected', 'cancelled', 'failed'],
      required: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    answeredAt: {
      type: Date,
      default: null,
    },
    connectedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: Date.now,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: [0, 'Thời lượng cuộc gọi không thể âm'],
    },
  },
  { _id: false }
);

const gamePlayerSummarySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    displayName: {
      type: String,
      default: '',
    },
    avatarUrl: {
      type: String,
      default: '',
    },
    symbol: {
      type: String,
      default: '',
    },
  },
  { _id: false }
);

const gameMetadataSchema = new mongoose.Schema(
  {
    gameId: {
      type: String,
      required: true,
      trim: true,
    },
    gameType: {
      type: String,
      enum: [
        'caro',
        'word_chain',
        'draw_guess',
        'who_is_spy',
        'lucky_wheel',
        'bulls_cows',
        'rps',
        'chess',
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ['waiting', 'playing', 'finished', 'cancelled'],
      default: 'waiting',
    },
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    hostName: {
      type: String,
      default: '',
    },
    players: {
      type: [gamePlayerSummarySchema],
      default: [],
    },
    winnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    winnerName: {
      type: String,
      default: '',
    },
    isDraw: {
      type: Boolean,
      default: false,
    },
    endReason: {
      type: String,
      default: '',
    },
    summaryText: {
      type: String,
      default: '',
    },
    movesCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    wordsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
      default: null,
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
        values: ['text', 'image', 'file', 'audio', 'call', 'game', 'system'],
        message: 'Loại tin nhắn phải là text, image, file, audio, call, game hoặc system',
      },
      default: 'text',
      required: true,
    },
    callInfo: {
      type: callMetadataSchema,
      default: null,
    },
    gameInfo: {
      type: gameMetadataSchema,
      default: null,
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    recalledAttachments: {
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
    // Thu hồi cho mọi người (Recall for everyone)
    deletedForEveryoneAt: {
      type: Date,
      default: null,
    },
    // Xóa chỉ ở phía tôi (Delete for me: lưu danh sách userId đã ẩn tin nhắn này)
    deletedForUsers: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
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
        // Nếu đã thu hồi đối với mọi người, che giấu nội dung thực
        if (ret.deletedForEveryoneAt) {
          ret.content = 'Tin nhắn đã được thu hồi';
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

// Index hỗ trợ lọc tin nhắn đã xóa ở phía cá nhân (Delete for me)
messageSchema.index({ conversationId: 1, deletedForUsers: 1 });

// Index hỗ trợ tìm kiếm nội dung tin nhắn
messageSchema.index({ conversationId: 1, content: 'text' });

// Index duy nhất chống trùng lặp bản ghi lịch sử cuộc gọi (Unique constraint trên callId)
messageSchema.index(
  { 'callInfo.callId': 1 },
  { unique: true, partialFilterExpression: { 'callInfo.callId': { $type: 'string' } } }
);

export const Message = mongoose.model('Message', messageSchema);

/**
 * Chuẩn hóa metadata tệp đính kèm khi lưu vào MongoDB
 * Đảm bảo luôn trích xuất và bảo toàn publicId, storage, resourceType và deliveryType
 */
export function normalizeAttachments(attachments = []) {
  if (!Array.isArray(attachments)) return [];
  return attachments.map((att) => {
    if (!att || typeof att !== 'object') return att;
    let publicId = att.publicId || null;
    let resourceType = att.resourceType || 'auto';
    let deliveryType = att.deliveryType || 'upload';
    let storage =
      att.storage ||
      (typeof att.url === 'string' && att.url.includes('secure') ? 'cloudinary' : 'local');

    // Tự động phân giải publicId từ secure URL nếu client không truyền
    if (!publicId && typeof att.url === 'string') {
      const match = att.url.match(/\/api\/upload\/secure\/([^?#]+)/);
      if (match && match[1]) {
        try {
          publicId = decodeURIComponent(match[1]);
        } catch {
          publicId = match[1];
        }
      }
    }

    if (publicId && (publicId.startsWith('chatweb/attachments') || publicId.includes('attachments'))) {
      storage = 'cloudinary';
      deliveryType = 'authenticated';
      if (resourceType === 'auto') {
        const isImage =
          (att.mimeType || '').startsWith('image/') ||
          /\.(jpe?g|png|webp|gif)$/i.test(att.name || '');
        const isAudio =
          (att.mimeType || '').startsWith('audio/') ||
          /\.(webm|m4a|mp4|ogg|mp3|wav|aac)$/i.test(att.name || '');
        resourceType = isImage ? 'image' : isAudio ? 'video' : 'raw';
      }
    }

    const durationSeconds =
      typeof att.durationSeconds === 'number' && Number.isFinite(att.durationSeconds)
        ? Math.max(0, Math.min(3600, Math.round(att.durationSeconds)))
        : 0;
    const waveform = Array.isArray(att.waveform)
      ? att.waveform
          .slice(0, 48)
          .map((n) => Math.max(5, Math.min(100, Math.round(Number(n) || 0))))
      : undefined;

    return {
      url: att.url,
      name: att.name || 'attachment',
      size: typeof att.size === 'number' ? att.size : 0,
      mimeType: att.mimeType || 'application/octet-stream',
      storage,
      publicId,
      resourceType,
      deliveryType,
      ...(durationSeconds > 0 ? { durationSeconds } : {}),
      ...(waveform && waveform.length > 0 ? { waveform } : {}),
    };
  });
}
