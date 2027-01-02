const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { getAvatarURL } = require('../utils/avatarGenerator');

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true
  },
  password: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['user', 'artist', 'admin', 'superAdmin'],
    default: 'user'
  },
  isSuperAdmin: {
    type: Boolean,
    default: false
  },
  adminPermissions: {
    type: [String],
    default: []
  },
  adminTitle: {
    type: String,
    default: ''
  },
  profileImage: {
    type: String,
    default: null
  },
  profileMedia: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Media'
  },
  bio: {
    type: String,
    default: ''
  },
  city: {
    type: String,
    default: ''
  },
  age: {
    type: Number,
    min: 0,
    max: 120,
    default: null
  },
  heardFrom: {
    type: String,
    default: ''
  },
  socialLinks: {
    instagram: { type: String, default: '' },
    twitter: { type: String, default: '' },
    youtube: { type: String, default: '' },
    spotify: { type: String, default: '' }
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  resetPasswordOTP: {
    type: String
  },
  resetPasswordExpires: {
    type: Date
  },
  // Pending email change flow
  pendingEmail: {
    type: String,
    default: null
  },
  emailChangeOTP: {
    type: String,
    default: null
  },
  emailChangeExpires: {
    type: Date,
    default: null
  },
  walletBalance: {
    type: Number,
    default: 0,
    min: 0
  },
  lastLogin: {
    type: Date,
    default: null
  },
  currentLoginTime: {
    type: Date,
    default: null
  },
  isOnline: {
    type: Boolean,
    default: false
  },
  currentPage: {
    type: String,
    default: null
  },
  lastPageUpdate: {
    type: Date,
    default: null
  },
  // Blocking status
  isBlocked: {
    type: Boolean,
    default: false,
    index: true
  },
  blockReason: {
    type: String,
    default: ''
  },
  blockedAt: {
    type: Date,
    default: null
  },
  unblockReason: {
    type: String,
    default: ''
  },
  unblockedAt: {
    type: Date,
    default: null
  },
  unblockedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  typingTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  lastTypingAt: {
    type: Date,
    default: null
  },
  wishlist: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product'
  }],
  googleId: {
    type: String,
    default: null,
    index: true
  },
  googleEmail: {
    type: String,
    default: null
  },
  createdViaGoogle: {
    type: Boolean,
    default: false
  },
  termsAccepted: {
    type: Boolean,
    default: false
  },
  termsAcceptedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } });

// Hash password before saving
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare passwords
UserSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Method to get profile image (default to avatar if not uploaded)
UserSchema.methods.getDisplayProfileImage = function () {
  if (this.profileImage) {
    return this.profileImage;
  }
  return getAvatarURL(this.name);
};

// Virtual method to get profile image (default to avatar if not uploaded)
UserSchema.virtual('displayProfileImage').get(function () {
  if (this.profileImage) {
    return this.profileImage;
  }
  return getAvatarURL(this.name);
});

module.exports = mongoose.model('User', UserSchema);