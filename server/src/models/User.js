import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, 'Tên đăng nhập là bắt buộc'],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [3, 'Tên đăng nhập phải có ít nhất 3 ký tự'],
      maxlength: [30, 'Tên đăng nhập tối đa 30 ký tự'],
      match: [/^[a-zA-Z0-9_]+$/, 'Tên đăng nhập chỉ chứa chữ cái, số và dấu gạch dưới'],
      index: true,
    },
    email: {
      type: String,
      required: false,
      default: undefined,
      trim: true,
      lowercase: true,
      match: [
        /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
        'Định dạng email không hợp lệ',
      ],
    },
    emailLinkedAt: {
      type: Date,
      default: null,
    },
    passwordHash: {
      type: String,
      required: false,
      default: null,
      select: false, // Không trả về trường này theo mặc định trong queries
    },
    googleSub: {
      type: String,
      trim: true,
      default: undefined,
      select: false, // Không trả về googleSub qua API mặc định
    },
    authProviders: {
      type: [String],
      enum: ['local', 'google'],
      default: ['local'],
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    googleLinkedAt: {
      type: Date,
      default: null,
    },
    displayName: {
      type: String,
      required: [true, 'Tên hiển thị là bắt buộc'],
      trim: true,
      maxlength: [50, 'Tên hiển thị tối đa 50 ký tự'],
    },
    avatarUrl: {
      type: String,
      default: function () {
        return `https://api.dicebear.com/7.x/bottts/svg?seed=${this.username || 'user'}`;
      },
    },
    bio: {
      type: String,
      trim: true,
      maxlength: [200, 'Tiểu sử tối đa 200 ký tự'],
      default: '',
    },
    lastSeen: {
      type: Date,
      default: Date.now,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
      index: true,
    },
    accountStatus: {
      type: String,
      enum: ['active', 'suspended'],
      default: 'active',
      index: true,
    },
    suspendedReason: {
      type: String,
      default: '',
      maxlength: 300,
    },
    suspendedAt: {
      type: Date,
      default: null,
    },
    autoSuspendedUntil: {
      type: Date,
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    messagingPermission: {
      type: String,
      enum: ['normal', 'trusted_tester', 'restricted'],
      default: 'normal',
      index: true,
    },
    trustedTesterExpiresAt: {
      type: Date,
      default: null,
    },
    messageRestrictedUntil: {
      type: Date,
      default: null,
      index: true,
    },
    spamCooldownUntil: {
      type: Date,
      default: null,
    },
    spamViolationCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastSpamViolationAt: {
      type: Date,
      default: null,
    },
    spamWarningReason: {
      type: String,
      default: '',
      maxlength: 300,
    },
    spamViolationHistory: [
      {
        _id: false,
        level: { type: Number },
        action: { type: String },
        reason: { type: String },
        details: { type: String, default: '' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    callPermission: {
      type: String,
      enum: ['blocked', 'limited', 'allowed'],
      default: 'limited',
    },
    voiceCallEnabled: {
      type: Boolean,
      default: true,
    },
    videoCallEnabled: {
      type: Boolean,
      default: true,
    },
    maxCallMinutes: {
      type: Number,
      default: 5,
      min: 0,
      max: 1440,
    },
    dailyCallMinutes: {
      type: Number,
      default: 15,
      min: 0,
      max: 1440,
    },
    dailyCallUsage: {
      dateKey: { type: String, default: '' },
      usedSeconds: { type: Number, default: 0, min: 0 },
    },
    blockedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    chatSettings: {
      incomingRingtone: {
        type: String,
        trim: true,
        default: 'e-la-khong-the',
        maxlength: 80,
      },
      defaultWallpaper: {
        type: { type: String, enum: ['preset', 'image'], default: 'preset' },
        value: { type: String, default: 'default', maxlength: 500 },
      },
      conversationWallpapers: {
        type: Map,
        of: new mongoose.Schema(
          {
            type: { type: String, enum: ['preset', 'image'], default: 'preset' },
            value: { type: String, default: 'default', maxlength: 500 },
          },
          { _id: false }
        ),
        default: () => ({}),
      },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: function (doc, ret) {
        ret.hasPassword = Boolean(ret.passwordHash);
        ret.isGoogleLinked = Boolean(ret.googleSub || (Array.isArray(ret.authProviders) && ret.authProviders.includes('google')));
        delete ret.passwordHash;
        delete ret.googleSub;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform: function (doc, ret) {
        ret.hasPassword = Boolean(ret.passwordHash);
        ret.isGoogleLinked = Boolean(ret.googleSub || (Array.isArray(ret.authProviders) && ret.authProviders.includes('google')));
        delete ret.passwordHash;
        delete ret.googleSub;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ blockedUsers: 1 });
userSchema.index({ googleSub: 1 }, { unique: true, sparse: true });
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);

// Method kiểm tra mật khẩu
userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.passwordHash || typeof candidatePassword !== 'string' || !candidatePassword) {
    return false;
  }
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Static method hash mật khẩu
userSchema.statics.hashPassword = async function (plainPassword) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plainPassword, salt);
};

export const User = mongoose.model('User', userSchema);

/**
 * Đảm bảo index email_1 trên MongoDB sử dụng partialFilterExpression
 * để nhiều tài khoản không có email không bị lỗi E11000, không xóa/sửa dữ liệu cũ.
 */
export async function ensureUserEmailPartialIndex() {
  try {
    const indexes = await User.collection.indexes();
    const emailIdx = indexes.find((idx) => idx.name === 'email_1');
    if (emailIdx && !emailIdx.partialFilterExpression) {
      await User.collection.dropIndex('email_1');
    }
    await User.syncIndexes();
  } catch (err) {
    // Bỏ qua nếu collection chưa tồn tại
    if (err?.codeName !== 'NamespaceNotFound' && err?.code !== 26) {
      console.warn('[User Index] Không thể đồng bộ partial index email:', err?.message);
    }
  }
}
