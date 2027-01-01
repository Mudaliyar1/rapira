const Transaction = require('../models/Transaction');

async function getUserRefundsData(userId, query = {}) {
  const { search = '', type = 'all', role = 'all', startDate = '', endDate = '' } = query;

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

  if (search && search.trim()) {
    const term = search.trim().toLowerCase();
    refunds = refunds.filter(tx => {
      const reason = tx.metadata && typeof tx.metadata.get === 'function'
        ? tx.metadata.get('refundReason')
        : (tx.metadata && tx.metadata.refundReason);
      const hay = [tx.paymentId, tx.orderId, tx.type, tx.description, reason]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
  }

  const totalRefunded = refunds.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const refundedToYouCount = refunds.filter(tx => tx.user && String(tx.user) === String(userId)).length;
  const orderRefundedCount = refunds.filter(tx => tx.payee && String(tx.payee) === String(userId)).length;

  return {
    refunds,
    totalRefunded,
    refundedToYouCount,
    orderRefundedCount,
    filters: { search, type, role, startDate, endDate }
  };
}

module.exports = { getUserRefundsData };
