const Transaction = require('../models/Transaction');
const { fetchRefundStatus } = require('./paymentService');

function getMetaValue(tx, key) {
  if (!tx || !tx.metadata) return null;
  if (typeof tx.metadata.get === 'function') return tx.metadata.get(key);
  return tx.metadata[key] || null;
}

/**
 * Syncs live Razorpay refund status (pending -> processed / failed) for refunded transactions.
 */
async function syncPendingRefundStatuses(transactions = []) {
  if (!Array.isArray(transactions) || transactions.length === 0) return;

  const toSync = transactions.filter(tx => {
    if (!tx || tx.status !== 'refunded') return false;
    const refundId = getMetaValue(tx, 'razorpayRefundId');
    const currentStatus = getMetaValue(tx, 'razorpayRefundStatus');
    return Boolean(refundId) && (!currentStatus || currentStatus === 'pending');
  });

  if (toSync.length === 0) return;

  await Promise.allSettled(toSync.map(async (tx) => {
    const refundId = getMetaValue(tx, 'razorpayRefundId');
    const res = await fetchRefundStatus(refundId);
    if (!res.success || !res.status) return;

    // Update in-memory object for immediate rendering
    if (typeof tx.metadata?.set === 'function') {
      tx.metadata.set('razorpayRefundStatus', res.status);
    } else {
      tx.metadata = tx.metadata || {};
      tx.metadata.razorpayRefundStatus = res.status;
    }

    // Persist to DB
    await Transaction.updateOne(
      { _id: tx._id },
      { $set: { 'metadata.razorpayRefundStatus': res.status } }
    );
  }));
}

async function getUserRefundsData(userId, query = {}) {
  const { search = '', type = 'all', role = 'all', refundStatus = 'all', startDate = '', endDate = '' } = query;

  const mongoQuery = {
    status: 'refunded',
    $or: [{ user: userId }, { payee: userId }]
  };

  if (type && type !== 'all') {
    mongoQuery.type = type;
  }

  if (role === 'payer') {
    delete mongoQuery.$or;
    mongoQuery.user = userId;
  } else if (role === 'payee') {
    delete mongoQuery.$or;
    mongoQuery.payee = userId;
  }

  if (startDate || endDate) {
    mongoQuery.createdAt = {};
    if (startDate) mongoQuery.createdAt.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      mongoQuery.createdAt.$lte = end;
    }
  }

  let refunds = await Transaction.find(mongoQuery)
    .sort({ updatedAt: -1, createdAt: -1 })
    .lean();

  await syncPendingRefundStatuses(refunds);

  if (refundStatus && refundStatus !== 'all') {
    refunds = refunds.filter(tx => {
      const st = (getMetaValue(tx, 'razorpayRefundStatus') || 'pending').toLowerCase();
      return st === refundStatus.toLowerCase();
    });
  }

  if (search && search.trim()) {
    const term = search.trim().toLowerCase();
    refunds = refunds.filter(tx => {
      const reason = getMetaValue(tx, 'refundReason');
      const refundId = getMetaValue(tx, 'razorpayRefundId');
      const hay = [tx.paymentId, tx.orderId, tx.type, tx.description, reason, refundId]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
  }

  const totalRefunded = refunds.reduce((sum, tx) => {
    const refundedAmt = getMetaValue(tx, 'refundedAmount');
    return sum + (Number(refundedAmt || tx.amount) || 0);
  }, 0);
  const refundedToYouCount = refunds.filter(tx => tx.user && String(tx.user) === String(userId)).length;
  const orderRefundedCount = refunds.filter(tx => tx.payee && String(tx.payee) === String(userId)).length;

  return {
    refunds,
    totalRefunded,
    refundedToYouCount,
    orderRefundedCount,
    filters: { search, type, role, refundStatus, startDate, endDate }
  };
}

module.exports = { getUserRefundsData, syncPendingRefundStatuses };
