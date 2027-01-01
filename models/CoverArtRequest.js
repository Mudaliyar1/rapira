const mongoose = require('mongoose');

const CoverArtRequestSchema = new mongoose.Schema({
  artist: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  designer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  package: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CoverArtPackage',
    required: true
  },
  packageTitle: {
    type: String,
    required: true,
    trim: true
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  deliveryDays: {
    type: Number,
    default: 3
  },
  releaseTitle: {
    type: String,
    required: true,
    trim: true,
    maxlength: 150
  },
  brief: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000
  },
  referenceNotes: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1000
  },
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    default: 'pending',
    index: true
  },
  designerNote: {
    type: String,
    default: '',
    trim: true
  },
  completedArtworkUrl: {
    type: String,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'paid', 'free'],
    default: 'unpaid',
    index: true
  },
  platformFee: {
    type: Number,
    default: 0
  },
  totalAmountPaid: {
    type: Number,
    default: 0
  },
  razorpayOrderId: {
    type: String,
    default: null
  },
  razorpayPaymentId: {
    type: String,
    default: null
  },
  paidAt: {
    type: Date,
    default: null
  },
  deletedByArtist: {
    type: Boolean,
    default: false,
    index: true
  },
  deletedByDesigner: {
    type: Boolean,
    default: false,
    index: true
  }
}, { timestamps: true });

module.exports = mongoose.model('CoverArtRequest', CoverArtRequestSchema);
