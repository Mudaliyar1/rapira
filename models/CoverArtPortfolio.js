const mongoose = require('mongoose');

const CoverArtPortfolioSchema = new mongoose.Schema({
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
    maxlength: 120
  },
  description: {
    type: String,
    default: '',
    trim: true,
    maxlength: 500
  },
  category: {
    type: String,
    enum: ['Single Cover', 'Album Cover', 'EP Cover', 'Mixtape', 'Poster', 'Other'],
    default: 'Single Cover'
  },
  imageUrl: {
    type: String,
    required: true
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('CoverArtPortfolio', CoverArtPortfolioSchema);
