import mongoose from 'mongoose';

const callSessionSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    callerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    calleeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
      index: true,
    },
    callMode: {
      type: String,
      enum: ['direct', 'group'],
      default: 'direct',
      index: true,
    },
    callType: {
      type: String,
      enum: ['voice', 'video'],
      required: true,
    },
    maxParticipants: {
      type: Number,
      default: 2,
      min: 2,
      max: 12,
    },
    participants: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        status: {
          type: String,
          enum: ['ringing', 'joined', 'declined', 'missed', 'left'],
          default: 'ringing',
        },
        joinedAt: { type: Date, default: null },
        leftAt: { type: Date, default: null },
        durationSeconds: { type: Number, default: 0, min: 0 },
      },
    ],
    status: {
      type: String,
      enum: [
        'ringing',
        'connected',
        'ended',
        'rejected',
        'missed',
        'cancelled',
        'failed',
        'terminated_by_admin',
        'timeout_limit',
      ],
      default: 'ringing',
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      index: true,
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
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAllowedSeconds: {
      type: Number,
      required: true,
      default: 300,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    endReason: {
      type: String,
      default: '',
    },
    terminatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    issuedTurnUsernames: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        username: { type: String },
        issuedAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
  }
);

callSessionSchema.index({ status: 1, expiresAt: 1 });
callSessionSchema.index({ callerId: 1, startedAt: -1 });

export const CallSession = mongoose.model('CallSession', callSessionSchema);
