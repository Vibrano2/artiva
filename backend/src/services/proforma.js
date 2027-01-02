const fb = require('../config/firebase');
const { PaystackService } = require('./paystack');
const { EscrowService } = require('./escrow');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { round2, notify, requirePositiveAmount } = require('../utils/helpers');

const now = () => fb.FieldValue.serverTimestamp();

const ProformaService = {
  async submit({ artisanUid, isAdmin, body }) {
    const jobId = body.job_id || body.jobId;
    const supplierName = String(body.supplier_name || body.supplierName || '').trim();
    const invoicePath = body.invoice_document_path || body.invoiceUrl || body.invoice_url;
    if (!jobId) throw new ApiError(400, 'job_id is required');
    if (!supplierName) throw new ApiError(400, 'supplier_name is required');
    const totalAmount = requirePositiveAmount(body.total_amount ?? body.totalAmount, 'total_amount');
    if (!invoicePath || typeof invoicePath !== 'string' || !/^uploads\/proforma\/[a-f0-9]+\.(jpg|png|webp|pdf)$/.test(invoicePath)) {
      throw new ApiError(400, 'Upload a valid proforma document first (POST /api/proforma/upload/:jobId).', 'INVOICE_REQUIRED');
    }
    let items = [];
    if (body.items !== undefined) {
      if (!Array.isArray(body.items)) throw new ApiError(400, 'items must be an array');
      items = body.items.slice(0, 100).map((item) => ({
        name: String(item?.name || item?.description || '').slice(0, 200),
        quantity: Number(item?.quantity ?? 1),
        amount: Number(item?.amount ?? item?.price ?? 0),
      }));
      if (items.some((i) => !Number.isFinite(i.quantity) || !Number.isFinite(i.amount) || i.amount < 0)) {
        throw new ApiError(400, 'items contain invalid quantities or amounts');
      }
    }
    const materialsCost = body.materials_cost !== undefined ? requirePositiveAmount(body.materials_cost, 'materials_cost') : null;

    const jobSnap = await fb.db.collection('jobs').doc(jobId).get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (job.artisanId !== artisanUid && !isAdmin) {
      throw new ApiError(403, 'Only the assigned artisan can submit proforma invoices for this job.', 'PERMISSION_DENIED');
    }
    if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
      throw new ApiError(409, `Job is ${job.status}; proformas can no longer be submitted.`, 'JOB_CLOSED');
    }
    // One materials path per job: a materials order (active or paid) blocks
    // the proforma path so the same materials are never paid for twice.
    await require('./materials').assertNoMaterialsConflict(jobId);
    const jobValue = Number(job.locked_job_value ?? job.budget ?? job.job_value ?? 0);
    if (jobValue > 0 && totalAmount > jobValue) {
      throw new ApiError(400, 'Proforma amount exceeds the job value held in escrow.', 'AMOUNT_EXCEEDS_ESCROW');
    }

    // The invoice must be an upload this artisan made for this job.
    const uploadSnap = await fb.db.collection('uploads').where('path', '==', invoicePath).limit(1).get();
    if (uploadSnap.empty) throw new ApiError(400, 'Invoice document not found. Upload it first.', 'INVOICE_NOT_FOUND');
    const upload = uploadSnap.docs[0].data();
    if (upload.jobId !== jobId || (upload.uid !== artisanUid && !isAdmin)) {
      throw new ApiError(403, 'This invoice document does not belong to this job.', 'PERMISSION_DENIED');
    }

    const supplierAccount = body.supplier_account || body.supplierAccount || {};
    const data = {
      jobId, job_id: jobId,
      artisanId: artisanUid, artisan_uid: artisanUid,
      supplier_name: supplierName,
      total_amount: totalAmount,
      materials_cost: materialsCost,
      items,
      invoice_document_path: invoicePath,
      supplierAccount: {
        accountNumber: String(supplierAccount.account_number || supplierAccount.accountNumber || ''),
        bankCode: String(supplierAccount.bank_code || supplierAccount.bankCode || ''),
        accountName: String(supplierAccount.account_name || supplierAccount.accountName || ''),
      },
      status: 'pending', payoutStatus: 'pending',
      createdAt: now(), updatedAt: now(),
    };
    const docRef = await fb.db.collection('proformas').add(data);
    if (process.env.ADMIN_UID) {
      await notify(process.env.ADMIN_UID, {
        type: 'proforma_submitted',
        message: `New proforma invoice submitted for ₦${totalAmount} on job ${jobId}.`,
        jobId, extra: { proformaId: docRef.id },
      }).catch(() => {});
    }
    Logger.info(`Proforma submitted: ${docRef.id} for job ${jobId} (₦${totalAmount})`);
    return { id: docRef.id, ...data };
  },

  /**
   * Approve + disburse. Transactional claim pending→processing, cumulative cap
   * against escrow available for disbursement (jobValue − commission; the ₦500
   * fee and commission are never disbursable), deterministic transfer reference.
   * Transfer failure returns the proforma to pending, never marked paid.
   */
  async approve(id, { supplierRecipientCode, notes, adminUid }) {
    const proformaRef = fb.db.collection('proformas').doc(id);
    const snap0 = await proformaRef.get();
    if (!snap0.exists) throw new ApiError(404, 'Proforma invoice not found', 'PROFORMA_NOT_FOUND');
    const jobId = snap0.data().jobId;
    const jobSnap = await fb.db.collection('jobs').doc(jobId).get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    // Defense in depth: never disburse a proforma on a job whose materials
    // were paid through a materials order (separate escrow).
    await require('./materials').assertNoMaterialsConflict(jobId);
    if (!job.paymentReference) throw new ApiError(409, 'Job has no escrow payment; proforma cannot be disbursed.', 'ESCROW_NOT_HELD');
    const payRef = fb.db.collection('payments').doc(job.paymentReference);
    const paySnap0 = await payRef.get();
    if (!paySnap0.exists) throw new ApiError(404, 'Payment document not found', 'PAYMENT_NOT_FOUND');
    const disbursedBefore = await EscrowService.proformaDisbursed(jobId, paySnap0.data());

    const jobRef = fb.db.collection('jobs').doc(jobId);
    let claim = null;
    await fb.db.runTransaction(async (tx) => {
      const [pSnap, paySnap, jobSnapTx] = await Promise.all([tx.get(proformaRef), tx.get(payRef), tx.get(jobRef)]);
      const p = pSnap.data(); const payment = paySnap.data();
      if (jobSnapTx.data()?.openDisputeId) {
        throw new ApiError(409, 'Funds are frozen by an open dispute; proforma disbursement is blocked until it is resolved.', 'DISPUTE_FROZEN');
      }
      if (p.status === 'approved' && p.payoutStatus === 'disbursed') { claim = { alreadyApproved: true, proforma: p }; return; }
      if (p.payoutStatus === 'transfer_pending') { claim = { transferPending: true, proforma: p }; return; }
      // Incident payout pause: no supplier disbursement claim.
      require('./payoutPause').assertPayoutsNotPaused();
      // One disbursement in flight per payment, enforced inside the
      // claim transaction (concurrent proformas / release / refund all
      // check this flag transactionally, so escrow cannot overpay).
      if (payment.disbursementInFlight && payment.disbursementInFlight !== id) {
        throw new ApiError(409, 'Another supplier disbursement is in flight for this job; retry after it settles.', 'DISBURSEMENT_IN_FLIGHT');
      }
      if (payment.disbursementInFlight === id && p.status === 'processing'
        && Date.now() - Number(payment.disbursementClaimedAtMs || 0) < 2 * 60 * 1000) {
        throw new ApiError(409, 'This disbursement is already being processed.', 'DISBURSEMENT_IN_FLIGHT');
      }
      if (!['pending', 'processing'].includes(p.status)) {
        throw new ApiError(409, `Proforma is ${p.status}; it cannot be approved.`, 'PROFORMA_NOT_PENDING');
      }
      if (payment.status !== 'paid' || !EscrowService.HELD_STATES.includes(payment.escrowStatus)) {
        throw new ApiError(409, `Escrow is ${payment.escrowStatus}; proforma cannot be disbursed.`, 'ESCROW_NOT_HELD');
      }
      const breakdown = EscrowService.breakdownForPayment(payment); // snapshotted commission
      // Cap math from the payment read INSIDE this transaction, never a
      // pre-read: concurrent approvals serialize here.
      const disbursedInTx = typeof payment.proformaDisbursedTotal === 'number'
        ? payment.proformaDisbursedTotal : disbursedBefore;
      const alreadyCounted = p.countedInEscrow ? Number(p.total_amount) : 0;
      const cumulative = round2(disbursedInTx - alreadyCounted + Number(p.total_amount));
      if (cumulative > breakdown.artisanLabor) {
        throw new ApiError(409, `Cumulative proforma disbursement ₦${cumulative} exceeds escrow available for disbursement ₦${breakdown.artisanLabor}.`, 'PROFORMA_CAP_EXCEEDED');
      }
      tx.update(proformaRef, { status: 'processing', payoutStatus: 'processing', approvedBy: adminUid || null, approvalNotes: notes || null, updatedAt: now() });
      tx.update(payRef, { disbursementInFlight: id, disbursementClaimedAtMs: Date.now(), updatedAt: now() });
      claim = { proforma: p, payment };
    });
    if (claim.alreadyApproved) return { id, status: 'approved', payoutStatus: 'disbursed', alreadyApproved: true };
    if (claim.transferPending) {
      // Reconcile with Paystack; never initiate a second transfer.
      let transfer = null;
      try { transfer = await PaystackService.verifyTransfer(`proforma_${id}`); } catch { transfer = null; }
      const status = String(transfer?.status || '').toLowerCase();
      if (status === 'success') {
        await this.applyTransferOutcome(id, true, transfer);
        return { id, status: 'approved', payoutStatus: 'disbursed' };
      }
      if (['failed', 'reversed'].includes(status)) {
        await this.applyTransferOutcome(id, false, transfer);
        throw new ApiError(502, 'The supplier transfer failed at the bank; the proforma is pending again and can be re-approved.', 'TRANSFER_FAILED');
      }
      return { id, status: 'processing', payoutStatus: 'transfer_pending', transferPending: true };
    }

    const p = claim.proforma;
    try {
      let recipientCode = (supplierRecipientCode || '').trim() || p.supplierRecipientCode || '';
      if (!recipientCode) {
        const acct = p.supplierAccount || {};
        if (!acct.accountNumber || !acct.bankCode) {
          throw new ApiError(400, 'Supplier payout account is required: provide supplier_recipient_code or supplier bank details on the proforma.', 'SUPPLIER_ACCOUNT_REQUIRED');
        }
        const resolved = await PaystackService.resolveAccount({ accountNumber: acct.accountNumber, bankCode: acct.bankCode });
        const recipient = await PaystackService.createTransferRecipient({
          name: resolved.account_name, accountNumber: acct.accountNumber, bankCode: acct.bankCode,
        });
        recipientCode = recipient.recipient_code;
      }
      const transfer = await PaystackService.initiateTransfer({
        amountInKobo: Math.round(Number(p.total_amount) * 100),
        recipientCode,
        reason: `Artiva supplier disbursement for job ${jobId}`,
        reference: `proforma_${id}`,
      });

      const transferStatus = String(transfer.status || '').toLowerCase();
      const settled = transferStatus === 'success';
      await fb.db.runTransaction(async (tx) => {
        const [pSnap, paySnap] = await Promise.all([tx.get(proformaRef), tx.get(payRef)]);
        const current = pSnap.data();
        const payment = paySnap.data();
        const base = typeof payment.proformaDisbursedTotal === 'number' ? payment.proformaDisbursedTotal : disbursedBefore;
        tx.update(proformaRef, {
          // Pending transfer is committed money (counted in escrow cap)
          // but NOT disbursed until transfer.success / verify confirms.
          status: settled ? 'approved' : 'processing',
          payoutStatus: settled ? 'disbursed' : 'transfer_pending',
          countedInEscrow: true,
          supplierRecipientCode: recipientCode,
          transferDetails: { status: transfer.status, transfer_code: transfer.transfer_code || null, reference: `proforma_${id}` },
          ...(settled ? { approvedAt: now() } : {}),
          updatedAt: now(),
        });
        tx.update(payRef, {
          disbursementInFlight: fb.FieldValue.delete(),
          ...(current.countedInEscrow ? {} : { proformaDisbursedTotal: round2(base + Number(p.total_amount)) }),
          updatedAt: now(),
        });
      });
      if (!settled) {
        return { id, status: 'processing', payoutStatus: 'transfer_pending', transferPending: true };
      }
    } catch (err) {
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(proformaRef);
        if (pSnap.data().status === 'processing') {
          tx.update(proformaRef, { status: 'pending', payoutStatus: 'pending', lastApprovalError: err.message, updatedAt: now() });
          tx.update(payRef, { disbursementInFlight: fb.FieldValue.delete(), updatedAt: now() });
        }
      }).catch(() => {});
      throw err;
    }

    await notify(p.artisanId, {
      type: 'proforma_approved',
      message: `Your proforma invoice for ₦${p.total_amount} was approved and paid to ${p.supplier_name}.`,
      jobId, amount: p.total_amount, supplier: p.supplier_name,
      extra: { proformaId: id },
    }).catch(() => {});
    Logger.info(`Proforma ${id} approved and disbursed (₦${p.total_amount})`);
    return { id, status: 'approved', payoutStatus: 'disbursed' };
  },

  /** Transfer webhook/verify outcome for a proforma. Idempotent. */
  async applyTransferOutcome(id, success, transfer = {}) {
    const proformaRef = fb.db.collection('proformas').doc(id);
    const snap = await proformaRef.get();
    if (!snap.exists) return { proforma_status: 'not_found' };
    const proforma = snap.data();
    if (proforma.payoutStatus === 'disbursed' && success) return { proforma_status: 'disbursed' };
    const jobSnap = await fb.db.collection('jobs').doc(proforma.jobId).get();
    const paymentReference = jobSnap.exists ? jobSnap.data().paymentReference : null;
    const payRef = paymentReference
      ? fb.db.collection('payments').doc(paymentReference) : null;
    await fb.db.runTransaction(async (tx) => {
      const pSnap = await tx.get(proformaRef);
      const current = pSnap.data();
      const paySnap = payRef ? await tx.get(payRef) : null;
      if (success) {
        tx.update(proformaRef, {
          status: 'approved', payoutStatus: 'disbursed', countedInEscrow: true,
          transferDetails: { status: transfer.status || 'success', transfer_code: transfer.transfer_code || null, reference: `proforma_${id}` },
          approvedAt: now(), updatedAt: now(),
        });
      } else {
        // Failed/reversed: money never left escrow; un-count and reopen.
        tx.update(proformaRef, {
          status: 'pending', payoutStatus: 'pending', countedInEscrow: false,
          lastApprovalError: `Transfer ${transfer.status || 'failed'} at Paystack`,
          transferDetails: { status: transfer.status || 'failed', transfer_code: transfer.transfer_code || null, reference: `proforma_${id}` },
          updatedAt: now(),
        });
        if (payRef && paySnap?.exists && current.countedInEscrow) {
          const base = Number(paySnap.data().proformaDisbursedTotal || 0);
          tx.update(payRef, {
            proformaDisbursedTotal: round2(Math.max(base - Number(current.total_amount), 0)),
            updatedAt: now(),
          });
        }
      }
    });
    if (success) {
      await notify(proforma.artisanId, {
        type: 'proforma_approved',
        message: `Your proforma invoice for ₦${proforma.total_amount} was approved and paid to ${proforma.supplier_name}.`,
        jobId: proforma.jobId, amount: proforma.total_amount, supplier: proforma.supplier_name,
        extra: { proformaId: id },
      }).catch(() => {});
    }
    return { proforma_status: success ? 'disbursed' : 'pending' };
  },

  async reject(id, reason) {
    const proformaRef = fb.db.collection('proformas').doc(id);
    let proforma = null;
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(proformaRef);
      if (!snap.exists) throw new ApiError(404, 'Proforma invoice not found', 'PROFORMA_NOT_FOUND');
      proforma = snap.data();
      if (proforma.status !== 'pending') {
        throw new ApiError(409, `Proforma is ${proforma.status}; it cannot be rejected.`, 'PROFORMA_NOT_PENDING');
      }
      tx.update(proformaRef, { status: 'rejected', payoutStatus: 'rejected', rejectionReason: reason || 'Rejected by admin', updatedAt: now() });
    });
    await notify(proforma.artisanId, {
      type: 'proforma_rejected',
      message: `Proforma invoice for ${proforma.supplier_name} was rejected: ${reason || 'Rejected by admin'}`,
      jobId: proforma.jobId, supplier: proforma.supplier_name,
      extra: { proformaId: id },
    }).catch(() => {});
    return { id, status: 'rejected' };
  },
};

module.exports = { ProformaService };
