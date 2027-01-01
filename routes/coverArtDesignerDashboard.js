const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const UserRole = require('../models/UserRole');
const User = require('../models/User');
const Message = require('../models/Message');
const CoverArtDesignerApplication = require('../models/CoverArtDesignerApplication');
const CoverArtPortfolio = require('../models/CoverArtPortfolio');
const CoverArtPackage = require('../models/CoverArtPackage');
const CoverArtRequest = require('../models/CoverArtRequest');
const { isLoggedIn } = require('../middleware/auth');
const { uploadFileToCloudinary } = require('../utils/mediaService');
const { scanChatMessage } = require('../utils/chatModeration');

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const extOk = /\.(jpeg|jpg|png|webp)$/i.test(path.extname(file.originalname || ''));
    const mimeOk = /^image\/(jpeg|jpg|png|webp)$/i.test(file.mimetype || '');
    cb(extOk && mimeOk ? null : new Error('Only JPG, PNG, and WEBP images are allowed'), extOk && mimeOk);
  }
});

async function requireCoverArtDesignerRole(req, res, next) {
  try {
    const roles = await UserRole.find({ user: req.session.user.id }).populate('role', 'name');
    const hasAccess = roles.some(entry => entry.role && entry.role.name && entry.role.name.toLowerCase() === 'cover art designer');
    if (!hasAccess) {
      req.flash('error', 'Your Cover Art Designer access is required to view this dashboard.');
      return res.redirect('/cover-art-designer-applications/apply');
    }
    const user = await User.findById(req.session.user.id);
    if (!user || user.isBlocked) {
      req.flash('error', 'Your account cannot access this dashboard.');
      return res.redirect('/users/profile');
    }
    req.designerUser = user;
    next();
  } catch (error) {
    console.error('Cover Art Designer access check error:', error);
    req.flash('error', 'Unable to verify Cover Art Designer access.');
    res.redirect('/users/profile');
  }
}

// Dashboard Overview
router.get('/', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const designerId = req.designerUser._id;
    const [application, portfolioCount, packagesCount, activePackagesCount, pendingRequests, inProgressRequests, completedRequests, recentRequests] = await Promise.all([
      CoverArtDesignerApplication.findOne({ user: designerId, status: 'approved' }).sort({ reviewedAt: -1 }),
      CoverArtPortfolio.countDocuments({ designer: designerId }),
      CoverArtPackage.countDocuments({ designer: designerId }),
      CoverArtPackage.countDocuments({ designer: designerId, isActive: true }),
      CoverArtRequest.countDocuments({ designer: designerId, status: 'pending' }),
      CoverArtRequest.countDocuments({ designer: designerId, status: 'in_progress' }),
      CoverArtRequest.countDocuments({ designer: designerId, status: 'completed' }),
      CoverArtRequest.find({ designer: designerId }).populate('artist', 'name email profileImage').sort({ createdAt: -1 }).limit(6)
    ]);

    res.render('cover-art-designer/dashboard-new', {
      layout: false,
      title: 'Cover Art Designer Dashboard',
      currentPath: '/cover-art-designer-dashboard',
      designerUser: req.designerUser,
      application,
      stats: {
        portfolioCount,
        packagesCount,
        activePackagesCount,
        pendingRequests,
        inProgressRequests,
        completedRequests
      },
      recentRequests
    });
  } catch (error) {
    console.error('Cover Art Designer dashboard error:', error);
    req.flash('error', 'Failed to load dashboard.');
    res.redirect('/users/profile');
  }
});

// Portfolio Management
router.get('/portfolio', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const items = await CoverArtPortfolio.find({ designer: req.designerUser._id }).sort({ createdAt: -1 });
    res.render('cover-art-designer/portfolio', {
      layout: false,
      title: 'My Portfolio',
      currentPath: '/cover-art-designer-dashboard/portfolio',
      designerUser: req.designerUser,
      items
    });
  } catch (error) {
    console.error('Portfolio load error:', error);
    req.flash('error', 'Failed to load portfolio.');
    res.redirect('/cover-art-designer-dashboard');
  }
});

router.post('/portfolio', isLoggedIn, requireCoverArtDesignerRole, imageUpload.single('artworkImage'), async (req, res) => {
  try {
    const { title, description, category } = req.body;
    if (!title || !title.trim()) {
      req.flash('error', 'Artwork title is required.');
      return res.redirect('/cover-art-designer-dashboard/portfolio');
    }
    if (!req.file) {
      req.flash('error', 'Please upload an artwork image (JPG, PNG, or WEBP).');
      return res.redirect('/cover-art-designer-dashboard/portfolio');
    }

    const uploaded = await uploadFileToCloudinary(req.file, {
      module: 'cover-art-portfolio',
      ownerId: req.designerUser._id
    });
    const imageUrl = (uploaded.result && uploaded.result.secure_url) || (uploaded.media && uploaded.media.secure_url);
    await CoverArtPortfolio.create({
      designer: req.designerUser._id,
      title: title.trim(),
      description: (description || '').trim(),
      category: category || 'Single Cover',
      imageUrl
    });

    req.flash('success', 'Artwork added to your portfolio!');
  } catch (error) {
    console.error('Portfolio upload error:', error);
    req.flash('error', error.message || 'Failed to upload portfolio artwork.');
  }
  res.redirect('/cover-art-designer-dashboard/portfolio');
});

router.post('/portfolio/:id/delete', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    await CoverArtPortfolio.findOneAndDelete({ _id: req.params.id, designer: req.designerUser._id });
    req.flash('success', 'Portfolio artwork deleted.');
  } catch (error) {
    console.error('Portfolio delete error:', error);
    req.flash('error', 'Failed to delete portfolio artwork.');
  }
  res.redirect('/cover-art-designer-dashboard/portfolio');
});

// Packages Management
router.get('/packages', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const packages = await CoverArtPackage.find({ designer: req.designerUser._id }).sort({ createdAt: -1 });
    res.render('cover-art-designer/packages', {
      layout: false,
      title: 'My Packages',
      currentPath: '/cover-art-designer-dashboard/packages',
      designerUser: req.designerUser,
      packages
    });
  } catch (error) {
    console.error('Packages load error:', error);
    req.flash('error', 'Failed to load packages.');
    res.redirect('/cover-art-designer-dashboard');
  }
});

router.post('/packages', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const { title, description, price, deliveryDays, revisions, features } = req.body;
    if (!title || !description) {
      req.flash('error', 'Package title and description are required.');
      return res.redirect('/cover-art-designer-dashboard/packages');
    }
    const parsedPrice = Math.max(0, Number(price) || 0);
    const parsedDays = Math.max(1, Number(deliveryDays) || 3);
    const parsedRevisions = Math.max(0, Number(revisions) || 0);
    const featureList = String(features || '')
      .split(/\r?\n|,/)
      .map(s => s.trim())
      .filter(Boolean);

    await CoverArtPackage.create({
      designer: req.designerUser._id,
      title: title.trim(),
      description: description.trim(),
      price: parsedPrice,
      deliveryDays: parsedDays,
      revisions: parsedRevisions,
      features: featureList,
      isActive: true
    });

    req.flash('success', parsedPrice === 0 ? 'Free package created!' : `Package created (₹${parsedPrice})!`);
  } catch (error) {
    console.error('Create package error:', error);
    req.flash('error', 'Failed to create package.');
  }
  res.redirect('/cover-art-designer-dashboard/packages');
});

router.post('/packages/:id/toggle', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const pkg = await CoverArtPackage.findOne({ _id: req.params.id, designer: req.designerUser._id });
    if (pkg) {
      pkg.isActive = !pkg.isActive;
      await pkg.save();
      req.flash('success', `Package "${pkg.title}" is now ${pkg.isActive ? 'active' : 'paused'}.`);
    }
  } catch (error) {
    console.error('Toggle package error:', error);
    req.flash('error', 'Failed to update package.');
  }
  res.redirect('/cover-art-designer-dashboard/packages');
});

router.post('/packages/:id/delete', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    await CoverArtPackage.findOneAndDelete({ _id: req.params.id, designer: req.designerUser._id });
    req.flash('success', 'Package deleted.');
  } catch (error) {
    console.error('Delete package error:', error);
    req.flash('error', 'Failed to delete package.');
  }
  res.redirect('/cover-art-designer-dashboard/packages');
});

// Requests Management
router.get('/requests', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const status = req.query.status || 'all';
    const payment = req.query.payment || 'all';
    const search = (req.query.search || '').trim().toLowerCase();

    const filter = { designer: req.designerUser._id, deletedByDesigner: { $ne: true } };
    if (['pending', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      filter.status = status;
    }
    if (['paid', 'unpaid', 'free'].includes(payment)) {
      filter.paymentStatus = payment;
    }

    let requests = await CoverArtRequest.find(filter)
      .populate('artist', 'name email profileImage')
      .sort({ createdAt: -1 });

    if (search) {
      requests = requests.filter(r => {
        const hay = [r.releaseTitle, r.packageTitle, r.artist && r.artist.name].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(search);
      });
    }

    res.render('cover-art-designer/requests', {
      layout: false,
      title: 'Cover Art Requests',
      currentPath: '/cover-art-designer-dashboard/requests',
      designerUser: req.designerUser,
      requests,
      selectedStatus: status,
      filters: { search: req.query.search || '', status, payment }
    });
  } catch (error) {
    console.error('Requests load error:', error);
    req.flash('error', 'Failed to load requests.');
    res.redirect('/cover-art-designer-dashboard');
  }
});

router.post('/requests/:id/start', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const requestDoc = await CoverArtRequest.findOne({ _id: req.params.id, designer: req.designerUser._id });
    if (!requestDoc || requestDoc.status !== 'pending') {
      req.flash('error', 'Request cannot be started.');
      return res.redirect('/cover-art-designer-dashboard/requests');
    }
    requestDoc.status = 'in_progress';
    await requestDoc.save();
    req.flash('success', `Marked "${requestDoc.releaseTitle}" as In Progress.`);
  } catch (error) {
    console.error('Start request error:', error);
    req.flash('error', 'Failed to update request.');
  }
  res.redirect('/cover-art-designer-dashboard/requests');
});

router.post('/requests/:id/complete', isLoggedIn, requireCoverArtDesignerRole, imageUpload.single('completedArtwork'), async (req, res) => {
  try {
    const requestDoc = await CoverArtRequest.findOne({ _id: req.params.id, designer: req.designerUser._id });
    if (!requestDoc || !['pending', 'in_progress'].includes(requestDoc.status)) {
      req.flash('error', 'This request is not available for completion.');
      return res.redirect('/cover-art-designer-dashboard/requests');
    }
    if (!req.file) {
      req.flash('error', 'Please upload the completed cover art image.');
      return res.redirect('/cover-art-designer-dashboard/requests');
    }

    const uploaded = await uploadFileToCloudinary(req.file, {
      module: 'cover-art-deliveries',
      ownerId: req.designerUser._id
    });
    requestDoc.completedArtworkUrl = (uploaded.result && uploaded.result.secure_url) || (uploaded.media && uploaded.media.secure_url);
    requestDoc.designerNote = (req.body.designerNote || '').trim();
    requestDoc.status = 'completed';
    requestDoc.completedAt = new Date();
    requestDoc.paymentStatus = Number(requestDoc.price) === 0 ? 'free' : 'unpaid';
    await requestDoc.save();

    req.flash('success', Number(requestDoc.price) === 0
      ? 'Cover art delivered! Artist can now download it for free.'
      : 'Cover art uploaded! Artist must complete payment to unlock and download it.');
  } catch (error) {
    console.error('Complete request error:', error);
    req.flash('error', error.message || 'Failed to complete request.');
  }
  res.redirect('/cover-art-designer-dashboard/requests');
});

router.post('/requests/:id/cancel', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const requestDoc = await CoverArtRequest.findOne({ _id: req.params.id, designer: req.designerUser._id });
    if (requestDoc && requestDoc.status === 'pending') {
      requestDoc.status = 'cancelled';
      requestDoc.designerNote = (req.body.designerNote || 'Cancelled by designer').trim();
      await requestDoc.save();
      req.flash('success', 'Request cancelled.');
    }
  } catch (error) {
    console.error('Cancel request error:', error);
    req.flash('error', 'Failed to cancel request.');
  }
  res.redirect('/cover-art-designer-dashboard/requests');
});

// Single-sided delete of Cover Art Request history from Designer Dashboard
router.post('/requests/:id/delete', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const updated = await CoverArtRequest.findOneAndUpdate(
      { _id: req.params.id, designer: req.designerUser._id },
      { deletedByDesigner: true },
      { new: true }
    );
    req.flash(updated ? 'success' : 'error', updated ? 'Request removed from your history.' : 'Request not found.');
  } catch (error) {
    console.error('Designer delete request error:', error);
    req.flash('error', 'Failed to remove request from history.');
  }
  res.redirect('/cover-art-designer-dashboard/requests');
});

// Messages with Artists (Anti-cheat protected)
router.get('/messages', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const designerId = req.designerUser._id;
    const requestedArtistId = req.query.artistId || null;

    // Find all artists who have messaged or requested from this designer
    const [requestArtists, messagePartners] = await Promise.all([
      CoverArtRequest.find({ designer: designerId }).distinct('artist'),
      Message.find({ $or: [{ sender: designerId }, { receiver: designerId }] }).sort({ createdAt: -1 }).lean()
    ]);

    const partnerIds = new Set(requestArtists.map(id => id.toString()));
    messagePartners.forEach(m => {
      const other = m.sender.toString() === designerId.toString() ? m.receiver.toString() : m.sender.toString();
      partnerIds.add(other);
    });
    if (requestedArtistId) partnerIds.add(requestedArtistId.toString());

    const artists = await User.find({ _id: { $in: Array.from(partnerIds) }, role: 'artist' })
      .select('name email profileImage city')
      .lean();

    let activeArtist = null;
    if (requestedArtistId) {
      activeArtist = artists.find(a => a._id.toString() === requestedArtistId.toString()) || null;
    }
    if (!activeArtist && artists.length > 0) {
      activeArtist = artists[0];
    }

    let thread = [];
    if (activeArtist) {
      thread = await Message.find({
        $or: [
          { sender: designerId, receiver: activeArtist._id },
          { sender: activeArtist._id, receiver: designerId }
        ],
        isDeleted: { $ne: true }
      }).sort({ createdAt: 1 }).lean();

      await Message.updateMany(
        { sender: activeArtist._id, receiver: designerId, isRead: false },
        { isRead: true, readAt: new Date() }
      );
    }

    res.render('cover-art-designer/messages', {
      layout: false,
      title: 'Message Artists',
      currentPath: '/cover-art-designer-dashboard/messages',
      designerUser: req.designerUser,
      artists,
      activeArtist,
      thread
    });
  } catch (error) {
    console.error('Designer messages error:', error);
    req.flash('error', 'Failed to load messages.');
    res.redirect('/cover-art-designer-dashboard');
  }
});

router.get('/messages/poll/:artistId', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const designerId = req.designerUser._id;
    const artistId = req.params.artistId;
    const messages = await Message.find({
      $or: [
        { sender: designerId, receiver: artistId },
        { sender: artistId, receiver: designerId }
      ],
      isDeleted: { $ne: true }
    }).sort({ createdAt: 1 }).lean();

    await Message.updateMany(
      { sender: artistId, receiver: designerId, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    res.json({ success: true, messages });
  } catch (error) {
    console.error('Designer poll messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to load messages.' });
  }
});

router.post('/messages/send', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  const { recipientId, content } = req.body;
  const wantsJson = (req.headers.accept || '').includes('application/json') || req.xhr;
  try {
    const recipient = await User.findById(recipientId);
    if (!recipient || recipient.role !== 'artist') {
      if (wantsJson) return res.status(404).json({ success: false, message: 'Artist not found.' });
      req.flash('error', 'Artist not found.');
      return res.redirect('/cover-art-designer-dashboard/messages');
    }

    const scan = await scanChatMessage({
      content,
      senderId: req.designerUser._id,
      receiverId: recipient._id,
      MessageModel: Message
    });

    if (scan.blocked) {
      if (wantsJson) return res.status(400).json({ success: false, message: scan.reason });
      req.flash('error', scan.reason);
      return res.redirect(`/cover-art-designer-dashboard/messages?artistId=${recipient._id}`);
    }

    const created = await Message.create({
      sender: req.designerUser._id,
      receiver: recipient._id,
      content: content.trim(),
      deliveredAt: new Date()
    });

    if (wantsJson) {
      return res.json({ success: true, message: created });
    }
    res.redirect(`/cover-art-designer-dashboard/messages?artistId=${recipient._id}`);
  } catch (error) {
    console.error('Designer send message error:', error);
    if (wantsJson) return res.status(500).json({ success: false, message: 'Failed to send message.' });
    req.flash('error', 'Failed to send message.');
    res.redirect('/cover-art-designer-dashboard/messages');
  }
});

// Cover Art Designer Refunded Status
router.get('/refunds', isLoggedIn, requireCoverArtDesignerRole, async (req, res) => {
  try {
    const { getUserRefundsData } = require('../utils/refundQueryHelper');
    const refundData = await getUserRefundsData(req.session.user.id, req.query);

    res.render('cover-art-designer/refunds', {
      layout: false,
      title: 'Refunded Status',
      currentPath: '/cover-art-designer-dashboard/refunds',
      designerUser: req.designerUser,
      ...refundData,
      currentUserId: req.session.user.id
    });
  } catch (error) {
    console.error('Cover Art Designer refunds error:', error);
    req.flash('error', 'Failed to load refunded transactions.');
    res.redirect('/cover-art-designer-dashboard');
  }
});

module.exports = router;
