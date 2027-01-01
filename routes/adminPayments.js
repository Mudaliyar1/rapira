const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { isLoggedIn, isAdmin, hasAdminPermission } = require('../middleware/auth');

async function verifyAdminPassword(req, password) {
    if (!password || !req.session || !req.session.user || !req.session.user.id) return false;
    const adminUser = await User.findById(req.session.user.id);
    if (!adminUser) return false;
    return adminUser.comparePassword(String(password));
}

// GET - All payments list
router.get('/', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const { type, status, payoutStatus, search, startDate, endDate } = req.query;
        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 5), 100);
        const skip = (page - 1) * limit;

        let query = {};

        if (type && type !== 'all') query.type = type;
        if (status && status !== 'all') query.status = status;
        if (payoutStatus && payoutStatus !== 'all') query.payoutStatus = payoutStatus;

        if (search) {
            // Find users matching search term for user/payee search
            const User = require('../models/User');
            const matchingUsers = await User.find({
                $or: [
                    { name: { $regex: search, $options: 'i' } },
                    { email: { $regex: search, $options: 'i' } }
                ]
            }).select('_id');
            const matchingUserIds = matchingUsers.map(u => u._id);

            query.$or = [
                { paymentId: { $regex: search, $options: 'i' } },
                { orderId: { $regex: search, $options: 'i' } },
                { description: { $regex: search, $options: 'i' } },
                { user: { $in: matchingUserIds } },
                { payee: { $in: matchingUserIds } }
            ];
        }

        if (startDate || endDate) {
            query.createdAt = {};
            if (startDate) query.createdAt.$gte = new Date(startDate);
            if (endDate) {
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                query.createdAt.$lte = end;
            }
        }

        const [transactions, filteredCount] = await Promise.all([
            Transaction.find(query)
            .populate('user', 'name email')
            .populate('payee', 'name email')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
            Transaction.countDocuments(query)
        ]);

        const totalPages = Math.max(Math.ceil(filteredCount / limit), 1);
        const hasPrev = page > 1;
        const hasNext = page < totalPages;

        // Calculate aggregated stats
        const [totalRevenueAgg, platformFeesAgg, pendingPayoutsAgg, totalRefundedAgg] = await Promise.all([
            Transaction.aggregate([
                { $match: { status: 'success' } },
                { $group: { _id: null, total: { $sum: '$amount' } } }
            ]),
            Transaction.aggregate([
                { $match: { status: 'success' } },
                { $group: { _id: null, total: { $sum: '$platformFee' } } }
            ]),
            Transaction.aggregate([
                { $match: { payoutStatus: 'pending', status: 'success' } },
                { $group: { _id: null, total: { $sum: '$netAmount' } } }
            ]),
            Transaction.aggregate([
                { $match: { status: 'refunded' } },
                { $group: { _id: null, total: { $sum: '$amount' } } }
            ])
        ]);

        const stats = {
            totalRevenue: totalRevenueAgg[0]?.total || 0,
            platformFees: platformFeesAgg[0]?.total || 0,
            pendingPayouts: pendingPayoutsAgg[0]?.total || 0,
            totalRefunded: totalRefundedAgg[0]?.total || 0,
            totalTransactions: filteredCount
        };

        const buildPageUrl = (nextPage) => {
            const params = new URLSearchParams();
            if (type && type !== 'all') params.set('type', type);
            if (status && status !== 'all') params.set('status', status);
            if (payoutStatus && payoutStatus !== 'all') params.set('payoutStatus', payoutStatus);
            if (search) params.set('search', search);
            if (startDate) params.set('startDate', startDate);
            if (endDate) params.set('endDate', endDate);
            params.set('page', String(nextPage));
            params.set('limit', String(limit));
            return `/admin/payments?${params.toString()}`;
        };

        const pageStart = Math.max(1, page - 2);
        const pageEnd = Math.min(totalPages, page + 2);
        const pageUrls = [];
        for (let currentPage = pageStart; currentPage <= pageEnd; currentPage++) {
            pageUrls.push({
                page: currentPage,
                url: buildPageUrl(currentPage),
                isCurrent: currentPage === page
            });
        }

        res.render('admin/payments/index', {
            layout: 'admin',
            title: 'Payment Management',
            currentPath: '/admin/payments',
            transactions,
            stats,
            filters: req.query,
            pagination: {
                page,
                limit,
                totalPages,
                totalTransactions: filteredCount,
                hasPrev,
                hasNext,
                prevUrl: hasPrev ? buildPageUrl(page - 1) : null,
                nextUrl: hasNext ? buildPageUrl(page + 1) : null,
                pageUrls
            }
        });
    } catch (error) {
        console.error('Error loading payments:', error);
        req.flash('error', 'Failed to load payments');
        res.redirect('/admin');
    }
});

// POST - Update payout status
router.post('/:id/payout-status', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const { payoutStatus } = req.body;
        const transaction = await Transaction.findById(req.params.id);

        if (!transaction) {
            req.flash('error', 'Transaction not found');
            return res.redirect('/admin/payments');
        }

        transaction.payoutStatus = payoutStatus;
        await transaction.save();

        req.flash('success', 'Payout status updated successfully');
        res.redirect('/admin/payments');
    } catch (error) {
        console.error('Error updating payout status:', error);
        req.flash('error', 'Failed to update payout status');
        res.redirect('/admin/payments');
    }
});

// GET - View transaction details
router.get('/view/:id', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const transaction = await Transaction.findById(req.params.id)
            .populate('user')
            .populate('payee');

        if (!transaction) {
            req.flash('error', 'Transaction not found');
            return res.redirect('/admin/payments');
        }

        let coverArtDetails = null;
        if (transaction.type === 'cover_art' && transaction.sourceId) {
            const CoverArtRequest = require('../models/CoverArtRequest');
            coverArtDetails = await CoverArtRequest.findById(transaction.sourceId).lean();
        }

        res.render('admin/payments/show', {
            layout: 'admin',
            title: 'Transaction Details',
            currentPath: '/admin/payments',
            tx: transaction,
            coverArtDetails
        });
    } catch (error) {
        console.error('Error viewing transaction:', error);
        req.flash('error', 'Failed to load transaction details');
        res.redirect('/admin/payments');
    }
});

// GET - Issue Refund page
router.get('/refund/:id', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const transaction = await Transaction.findById(req.params.id)
            .populate('user', 'name email')
            .populate('payee', 'name email');

        if (!transaction) {
            req.flash('error', 'Transaction not found');
            return res.redirect('/admin/payments');
        }

        res.render('admin/payments/refund', {
            layout: 'admin',
            title: 'Issue Refund',
            currentPath: '/admin/payments',
            tx: transaction
        });
    } catch (error) {
        console.error('Error loading refund page:', error);
        req.flash('error', 'Failed to load refund page');
        res.redirect('/admin/payments');
    }
});

// POST - Process Refund (requires admin password)
router.post('/refund/:id', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const { refundReason, adminPassword } = req.body;
        const passwordOk = await verifyAdminPassword(req, adminPassword);
        if (!passwordOk) {
            req.flash('error', 'Invalid admin password. Refund was not issued.');
            return res.redirect(`/admin/payments/refund/${req.params.id}`);
        }

        const transaction = await Transaction.findById(req.params.id);
        if (!transaction) {
            req.flash('error', 'Transaction not found');
            return res.redirect('/admin/payments');
        }
        if (transaction.status === 'refunded') {
            req.flash('info', 'This transaction has already been marked as refunded.');
            return res.redirect('/admin/payments');
        }

        transaction.status = 'refunded';
        transaction.payoutStatus = 'not_applicable';
        if (!transaction.metadata) transaction.metadata = new Map();
        transaction.metadata.set('refundReason', (refundReason || 'Issued by administrator').trim());
        transaction.metadata.set('refundedBy', req.session.user.id);
        transaction.metadata.set('refundedAt', new Date().toISOString());
        await transaction.save();

        req.flash('success', `Refund issued for ${transaction.paymentId}.`);
        res.redirect('/admin/payments');
    } catch (error) {
        console.error('Error issuing refund:', error);
        req.flash('error', 'Failed to issue refund');
        res.redirect('/admin/payments');
    }
});

// POST - Bulk delete transaction history (requires admin password)
router.post('/delete-selected', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const { adminPassword } = req.body;
        const passwordOk = await verifyAdminPassword(req, adminPassword);
        if (!passwordOk) {
            req.flash('error', 'Invalid admin password. Bulk delete cancelled.');
            return res.redirect('/admin/payments');
        }

        const rawIds = Array.isArray(req.body.transactionIds)
            ? req.body.transactionIds
            : (req.body.transactionIds ? [req.body.transactionIds] : []);
        const validIds = rawIds.filter(id => mongoose.Types.ObjectId.isValid(id));

        if (!validIds.length) {
            req.flash('error', 'Select at least one transaction to delete.');
            return res.redirect('/admin/payments');
        }

        const result = await Transaction.deleteMany({ _id: { $in: validIds } });
        req.flash('success', `Deleted ${result.deletedCount} transaction record(s).`);
        res.redirect('/admin/payments');
    } catch (error) {
        console.error('Error bulk deleting transactions:', error);
        req.flash('error', 'Failed to delete selected transactions');
        res.redirect('/admin/payments');
    }
});

// POST - Single delete transaction history (requires admin password)
router.post('/:id/delete', isLoggedIn, hasAdminPermission('manage_payments'), async (req, res) => {
    try {
        const { adminPassword } = req.body;
        const passwordOk = await verifyAdminPassword(req, adminPassword);
        if (!passwordOk) {
            req.flash('error', 'Invalid admin password. Delete cancelled.');
            return res.redirect('/admin/payments');
        }

        const deleted = await Transaction.findByIdAndDelete(req.params.id);
        req.flash(deleted ? 'success' : 'error', deleted ? 'Transaction record deleted.' : 'Transaction not found.');
        res.redirect('/admin/payments');
    } catch (error) {
        console.error('Error deleting transaction:', error);
        req.flash('error', 'Failed to delete transaction');
        res.redirect('/admin/payments');
    }
});

module.exports = router;
