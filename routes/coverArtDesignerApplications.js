const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const CoverArtDesignerApplication = require('../models/CoverArtDesignerApplication');
const User = require('../models/User');
const Role = require('../models/Role');
const UserRole = require('../models/UserRole');
const WebsiteSettings = require('../models/WebsiteSettings');
const { isLoggedIn, hasAdminPermission } = require('../middleware/auth');
const { uploadFileToCloudinary } = require('../utils/mediaService');
const { createOrder, verifyPayment } = require('../utils/paymentService');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png/.test(path.extname(file.originalname).toLowerCase()) && /image\/(jpeg|jpg|png)/.test(file.mimetype);
    cb(allowed ? null : new Error('Only JPG and PNG files are allowed'), allowed);
  }
});

const STATES = {
  'Andhra Pradesh': ['Visakhapatnam', 'Vijayawada', 'Tirupati'], 'Assam': ['Guwahati', 'Dibrugarh'],
  'Bihar': ['Patna', 'Gaya', 'Muzaffarpur'], 'Chandigarh': ['Chandigarh'], 'Chhattisgarh': ['Raipur', 'Bhilai'],
  'Delhi': ['New Delhi', 'Delhi'], 'Goa': ['Panaji', 'Margao'], 'Gujarat': ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot'],
  'Haryana': ['Gurugram', 'Faridabad', 'Panipat'], 'Himachal Pradesh': ['Shimla', 'Dharamshala'],
  'Jammu and Kashmir': ['Srinagar', 'Jammu'], 'Jharkhand': ['Ranchi', 'Jamshedpur'], 'Karnataka': ['Bengaluru', 'Mysuru', 'Mangaluru'],
  'Kerala': ['Kochi', 'Thiruvananthapuram', 'Kozhikode'], 'Madhya Pradesh': ['Bhopal', 'Indore', 'Gwalior'],
  'Maharashtra': ['Mumbai', 'Pune', 'Nagpur', 'Nashik'], 'Odisha': ['Bhubaneswar', 'Cuttack'],
  'Punjab': ['Amritsar', 'Ludhiana', 'Chandigarh'], 'Rajasthan': ['Jaipur', 'Jodhpur', 'Udaipur'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai'], 'Telangana': ['Hyderabad', 'Warangal'],
  'Uttar Pradesh': ['Lucknow', 'Noida', 'Kanpur', 'Varanasi'], 'Uttarakhand': ['Dehradun', 'Haridwar'],
  'West Bengal': ['Kolkata', 'Siliguri']
};

async function ensureCoverArtDesignerRole(adminUserId = null) {
  let role = await Role.findOne({ name: { $regex: '^cover art designer$', $options: 'i' } });
  if (!role) role = await Role.create({ name: 'Cover Art Designer', description: 'Creates cover art and visual assets for music releases', icon: 'bi-palette-fill', createdBy: adminUserId });
  return role;
}

function redirectError(req, res, message) {
  req.flash('error', message);
  return res.redirect('/cover-art-designer-applications/apply');
}

router.get('/apply', isLoggedIn, async (req, res) => {
  const role = await ensureCoverArtDesignerRole();
  if (role && await UserRole.exists({ user: req.session.user.id, role: role._id })) return res.redirect('/cover-art-designer-dashboard');
  const pendingApplication = await CoverArtDesignerApplication.findOne({ user: req.session.user.id, status: 'pending' });
  if (pendingApplication) return res.redirect('/cover-art-designer-applications/status');
  const websiteSettings = await WebsiteSettings.getSettings();
  res.render('cover-art-designer-applications/apply', { title: 'Apply as Cover Art Designer', websiteSettings, states: Object.keys(STATES), cityMap: STATES });
});

router.post('/apply', isLoggedIn, upload.single('idProofFile'), async (req, res) => {
  try {
    const { mobileNumber, yearsOfExperience, portfolioUrl, designTools, services, state, city, address, idProofType, agreedToTerms } = req.body;
    if (!mobileNumber || !/^\d{10}$/.test(mobileNumber) || yearsOfExperience === '' || !designTools || !services || !state || !city || !address || !idProofType || agreedToTerms !== 'on') return redirectError(req, res, 'Please complete all required fields and accept the terms.');
    if (!req.file) return redirectError(req, res, 'Please upload one ID proof file.');
    if (!Object.prototype.hasOwnProperty.call(STATES, state) || !STATES[state].includes(city)) return redirectError(req, res, 'Please select a valid state and city.');
    if (await CoverArtDesignerApplication.exists({ user: req.session.user.id, status: 'pending' })) return redirectError(req, res, 'You already have a pending Cover Art Designer application.');

    const { media } = await uploadFileToCloudinary(req.file, { module: 'coverArtDesignerApplication', ownerType: 'user', ownerId: req.session.user.id, folder: 'rapira/cover-art-designer-applications/proofs' });
    const settings = await WebsiteSettings.getSettings();
    const feeEnabled = Boolean(settings.registrationFees && settings.registrationFees.coverArtDesignerRegistrationFeeEnabled);
    const fee = feeEnabled ? Number(settings.registrationFees.coverArtDesignerRegistrationFee || 0) : 0;
    const data = { user: req.session.user.id, mobileNumber, yearsOfExperience: Number(yearsOfExperience), portfolioUrl: portfolioUrl || '', designTools, services, state, city, address, idProofType, idProofUrl: media.secure_url, idProofMedia: media._id, agreedToTerms: true, registrationFee: fee };

    if (!fee) {
      await CoverArtDesignerApplication.create({ ...data, status: 'pending', paymentStatus: 'n/a' });
      req.flash('success', 'Cover Art Designer application submitted for admin approval.');
      return res.redirect('/cover-art-designer-applications/status');
    }

    const order = await createOrder({ amount: fee, receipt: `cover_art_app_${Date.now()}`, notes: { type: 'cover_art_designer_application', userId: req.session.user.id } });
    if (!order.success) return redirectError(req, res, 'Unable to start the application payment. Please try again.');
    req.session.coverArtDesignerApplicationData = data;
    req.session.coverArtDesignerOrderId = order.data.id;
    if (req.session.save) await new Promise((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
    const user = await User.findById(req.session.user.id);
    return res.render('cover-art-designer-applications/payment', { layout: false, order: order.data, keyId: process.env.RAZORPAY_KEY_ID, currentUser: user, fee });
  } catch (error) {
    console.error('Cover Art Designer application error:', error);
    return redirectError(req, res, 'Failed to submit the application. Please try again.');
  }
});

router.post('/verify-payment', isLoggedIn, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const verification = verifyPayment({ orderId: razorpay_order_id, paymentId: razorpay_payment_id, signature: razorpay_signature });
    if (!verification.success || !req.session.coverArtDesignerApplicationData || req.session.coverArtDesignerOrderId !== razorpay_order_id) return res.status(400).send('Payment verification failed.');
    await CoverArtDesignerApplication.create({ ...req.session.coverArtDesignerApplicationData, status: 'pending', paymentStatus: 'paid', razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id });
    delete req.session.coverArtDesignerApplicationData;
    delete req.session.coverArtDesignerOrderId;
    req.flash('success', 'Payment completed. Your application is now awaiting admin approval.');
    res.redirect('/cover-art-designer-applications/status');
  } catch (error) {
    console.error('Cover Art Designer payment verification error:', error);
    req.flash('error', 'Payment verification failed.');
    res.redirect('/cover-art-designer-applications/apply');
  }
});

router.get('/status', isLoggedIn, async (req, res) => {
  const applications = await CoverArtDesignerApplication.find({ user: req.session.user.id }).sort({ createdAt: -1 });
  res.render('cover-art-designer-applications/status', { title: 'Cover Art Designer Application Status', applications });
});

router.get('/admin', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const status = req.query.status || 'all';
  const search = (req.query.search || '').trim().toLowerCase();
  const state = (req.query.state || '').trim();
  const city = (req.query.city || '').trim();
  const submittedFrom = (req.query.submittedFrom || '').trim();
  const submittedTo = (req.query.submittedTo || '').trim();
  const filter = status === 'all' ? {} : { status };
  if (state) filter.state = state;
  if (city) filter.city = city;
  if (submittedFrom || submittedTo) {
    filter.createdAt = {};
    if (submittedFrom && !Number.isNaN(Date.parse(submittedFrom))) filter.createdAt.$gte = new Date(submittedFrom);
    if (submittedTo && !Number.isNaN(Date.parse(submittedTo))) filter.createdAt.$lte = new Date(submittedTo);
    if (!Object.keys(filter.createdAt).length) delete filter.createdAt;
  }
  const applications = await CoverArtDesignerApplication.find(filter).populate('user', 'name email profileImage').populate('reviewedBy', 'name email').sort({ createdAt: -1 });
  const filteredApplications = search ? applications.filter(application => {
    const haystack = [application.user && application.user.name, application.user && application.user.email, application.city, application.state, application.address, application.portfolioUrl].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(search);
  }) : applications;
  const [states, cities] = await Promise.all([
    CoverArtDesignerApplication.distinct('state'),
    CoverArtDesignerApplication.distinct('city')
  ]);
  const stats = { total: await CoverArtDesignerApplication.countDocuments(), pending: await CoverArtDesignerApplication.countDocuments({ status: 'pending' }), approved: await CoverArtDesignerApplication.countDocuments({ status: 'approved' }), rejected: await CoverArtDesignerApplication.countDocuments({ status: 'rejected' }) };
  res.render('admin/cover-art-designer-applications-new', { layout: 'admin', title: 'Cover Art Designer Applications', currentPath: '/cover-art-designer-applications/admin', applications: filteredApplications, stats, selectedStatus: status, search, state, city, submittedFrom, submittedTo, states: states.filter(Boolean).sort(), cities: cities.filter(Boolean).sort() });
});

router.get('/admin/list', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  try {
    const search = (req.query.search || '').trim().toLowerCase();
    const status = req.query.status || 'all';
    const sortBy = req.query.sortBy || 'recent';

    const role = await Role.findOne({ name: { $regex: '^cover art designer$', $options: 'i' } });
    const userRoles = role
      ? await UserRole.find({ role: role._id }).populate('user').sort({ createdAt: -1 })
      : [];

    const uniqueAssignments = [];
    const seenUserIds = new Set();
    for (const entry of userRoles) {
      if (!entry.user) continue;
      const uid = entry.user._id.toString();
      if (seenUserIds.has(uid)) continue;
      seenUserIds.add(uid);
      uniqueAssignments.push(entry);
    }

    const userIds = uniqueAssignments.map(entry => entry.user._id);
    const approvedApplications = userIds.length
      ? await CoverArtDesignerApplication.find({ user: { $in: userIds }, status: 'approved' }).sort({ reviewedAt: -1, createdAt: -1 }).lean()
      : [];

    const applicationByUser = new Map();
    for (const appDoc of approvedApplications) {
      const uid = appDoc.user.toString();
      if (!applicationByUser.has(uid)) applicationByUser.set(uid, appDoc);
    }

    let designers = uniqueAssignments.map(entry => {
      const u = entry.user;
      const appDoc = applicationByUser.get(u._id.toString()) || null;
      return {
        user: u,
        assignedAt: entry.createdAt,
        application: appDoc,
        accessSource: appDoc ? 'application' : 'direct'
      };
    });

    const stats = {
      total: designers.length,
      approvedApps: designers.filter(d => d.accessSource === 'application').length,
      directGrants: designers.filter(d => d.accessSource === 'direct').length,
      blocked: designers.filter(d => d.user.isBlocked).length
    };

    if (search) {
      designers = designers.filter(d => {
        const hay = [
          d.user.name,
          d.user.email,
          d.user.city,
          d.application && d.application.city,
          d.application && d.application.state,
          d.application && d.application.designTools
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(search);
      });
    }

    if (status === 'active') {
      designers = designers.filter(d => !d.user.isBlocked);
    } else if (status === 'blocked') {
      designers = designers.filter(d => d.user.isBlocked);
    }

    if (sortBy === 'name') {
      designers.sort((a, b) => (a.user.name || '').localeCompare(b.user.name || ''));
    } else if (sortBy === 'email') {
      designers.sort((a, b) => (a.user.email || '').localeCompare(b.user.email || ''));
    }

    res.render('admin/cover-art-designers', {
      layout: 'admin',
      title: 'Cover Art Designers',
      currentPath: '/cover-art-designer-applications/admin/list',
      designers,
      stats,
      filters: { search: req.query.search || '', status, sortBy }
    });
  } catch (error) {
    console.error('Cover Art Designers list error:', error);
    req.flash('error', 'Failed to load Cover Art Designers.');
    res.redirect('/admin');
  }
});

router.post('/admin/designers/:userId/revoke', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  try {
    const role = await Role.findOne({ name: { $regex: '^cover art designer$', $options: 'i' } });
    if (role && mongoose.Types.ObjectId.isValid(req.params.userId)) {
      await UserRole.findOneAndDelete({ user: req.params.userId, role: role._id });
      req.flash('success', 'Cover Art Designer role revoked successfully.');
    } else {
      req.flash('error', 'Cover Art Designer role or user not found.');
    }
  } catch (error) {
    console.error('Revoke Cover Art Designer error:', error);
    req.flash('error', 'Failed to revoke Cover Art Designer role.');
  }
  res.redirect('/cover-art-designer-applications/admin/list');
});

router.post('/admin/designers/:userId/toggle-block', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      req.flash('error', 'User not found.');
      return res.redirect('/cover-art-designer-applications/admin/list');
    }
    if (user.isBlocked) {
      user.isBlocked = false;
      user.blockReason = '';
      user.blockedAt = null;
      user.unblockedAt = new Date();
      user.unblockedBy = req.session.user.id;
      req.flash('success', `${user.name} has been unblocked.`);
    } else {
      user.isBlocked = true;
      user.blockReason = (req.body.reason || 'Blocked by administrator from Cover Art Designers panel').trim();
      user.blockedAt = new Date();
      req.flash('success', `${user.name} has been blocked.`);
    }
    await user.save();
  } catch (error) {
    console.error('Toggle block Cover Art Designer error:', error);
    req.flash('error', 'Failed to update designer status.');
  }
  res.redirect('/cover-art-designer-applications/admin/list');
});

router.get('/admin/:id', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const application = await CoverArtDesignerApplication.findById(req.params.id).populate('user', 'name email profileImage phone').populate('reviewedBy', 'name email');
  if (!application) { req.flash('error', 'Cover Art Designer application not found.'); return res.redirect('/cover-art-designer-applications/admin'); }
  res.render('admin/cover-art-designer-application-details-new', { layout: 'admin', title: 'Cover Art Designer Application Details', currentPath: '/cover-art-designer-applications/admin', application });
});

router.post('/admin/:id/approve', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const application = await CoverArtDesignerApplication.findById(req.params.id);
  if (!application || application.status !== 'pending') { req.flash('error', 'Application is not available for approval.'); return res.redirect('/cover-art-designer-applications/admin'); }
  const role = await ensureCoverArtDesignerRole(req.session.user.id);
  await UserRole.findOneAndUpdate({ user: application.user, role: role._id }, { user: application.user, role: role._id }, { upsert: true, new: true, setDefaultsOnInsert: true });
  application.status = 'approved'; application.adminNotes = req.body.adminNotes || ''; application.reviewedBy = req.session.user.id; application.reviewedAt = new Date(); await application.save();
  req.flash('success', 'Cover Art Designer application approved and dashboard access granted.');
  res.redirect('/cover-art-designer-applications/admin');
});

router.post('/admin/:id/reject', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const application = await CoverArtDesignerApplication.findById(req.params.id);
  if (!application || application.status !== 'pending') { req.flash('error', 'Application is not available for rejection.'); return res.redirect('/cover-art-designer-applications/admin'); }
  application.status = 'rejected'; application.adminNotes = req.body.adminNotes || 'Application rejected by administrator.'; application.reviewedBy = req.session.user.id; application.reviewedAt = new Date(); await application.save();
  req.flash('success', 'Cover Art Designer application rejected.');
  res.redirect('/cover-art-designer-applications/admin');
});

router.post('/admin/delete-selected', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const ids = Array.isArray(req.body.applicationIds) ? req.body.applicationIds : (req.body.applicationIds ? [req.body.applicationIds] : []);
  if (!ids.length) { req.flash('error', 'Select at least one application to delete.'); return res.redirect('/cover-art-designer-applications/admin'); }
  const validIds = ids.filter(id => mongoose.Types.ObjectId.isValid(id));
  if (!validIds.length) { req.flash('error', 'The selected application records are invalid.'); return res.redirect('/cover-art-designer-applications/admin'); }
  const result = await CoverArtDesignerApplication.deleteMany({ _id: { $in: validIds } });
  req.flash('success', `Deleted ${result.deletedCount} application record(s).`);
  res.redirect('/cover-art-designer-applications/admin');
});

router.post('/admin/:id/delete', isLoggedIn, hasAdminPermission('manage_producer_applications'), async (req, res) => {
  const result = await CoverArtDesignerApplication.findByIdAndDelete(req.params.id);
  req.flash(result ? 'success' : 'error', result ? 'Application history deleted.' : 'Application not found.');
  res.redirect('/cover-art-designer-applications/admin');
});

module.exports = router;
