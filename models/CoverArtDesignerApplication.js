const mongoose = require('mongoose');

const CoverArtDesignerApplicationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  mobileNumber: { type: String, required: true, match: /^\d{10}$/ },
  yearsOfExperience: { type: Number, required: true, min: 0, max: 80 },
  portfolioUrl: { type: String, default: '' },
  designTools: { type: String, required: true },
  services: { type: String, required: true },
  state: { type: String, required: true },
  city: { type: String, required: true },
  address: { type: String, required: true },
  idProofType: {
    type: String,
    enum: ['Aadhaar Card', 'PAN Card', 'Driving License', 'Passport', 'Voter ID', 'Other'],
    required: true
  },
  idProofUrl: { type: String, required: true },
  idProofMedia: { type: mongoose.Schema.Types.ObjectId, ref: 'Media', default: null },
  agreedToTerms: { type: Boolean, required: true, default: false },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  paymentStatus: { type: String, enum: ['pending', 'paid', 'failed', 'n/a'], default: 'n/a' },
  razorpayOrderId: String,
  razorpayPaymentId: String,
  registrationFee: { type: Number, min: 0, default: 0 },
  adminNotes: { type: String, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null }
}, { timestamps: true });

CoverArtDesignerApplicationSchema.index({ user: 1, status: 1 });

module.exports = mongoose.model('CoverArtDesignerApplication', CoverArtDesignerApplicationSchema);
