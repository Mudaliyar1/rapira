const mongoose = require('mongoose');

const CoverArtPackageSchema = new mongoose.Schema({
  designer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 600
  },
  price: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  deliveryDays: {
    type: Number,
    required: true,
    min: 1,
    max: 90,
    default: 3
  },
  revisions: {
    type: Number,
    min: 0,
    max: 50,
    default: 2
  },
  features: {
    type: [String],
    default: []
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('CoverArtPackage', CoverArtPackageSchema);
