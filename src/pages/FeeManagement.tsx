import React, { useState } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { createRazorpayOrder, dispatchWhatsAppMessage } from '../services/apiService';

export const FeeManagement: React.FC = () => {
  const { students, integrationStatus, updateStudentFeeStatus, showToast } = useApp();
  const razorpayEnabled = Boolean(integrationStatus?.razorpayConfigured);
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Partial' | 'Unpaid'>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeReceiptId, setActiveReceiptId] = useState(students[0]?.id || '');
  const [reminderRecipient, setReminderRecipient] = useState('Rohan Thakur (+91 99341 55201)');
  const [reminderPhone, setReminderPhone] = useState('+91 99341 55201');
  const [reminderBody, setReminderBody] = useState(
    'Dear Sunil Thakur, November 2026 tuition fee of ₹1,800 for Rohan Thakur (Class 10 Found-A) is pending. Kindly clear at Sobhan branch or via UPI.'
  );
  const [busyAction, setBusyAction] = useState(false);

  const filtered = students.filter((s) => statusFilter === 'All' || s.feeStatus === statusFilter);
  const receiptStudent = students.find((s) => s.id === activeReceiptId) || students[0];

  const totalCollected = students.reduce((acc, s) => acc + s.feePaid, 0);
  const totalDue = students.reduce((acc, s) => acc + s.feeDue, 0);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openReminderFor = (id: string) => {
    const stu = students.find((s) => s.id === id);
    if (!stu) return;
    setReminderRecipient(`${stu.name} (${stu.phone})`);
    setReminderPhone(stu.phone);
    setReminderBody(
      `Dear ${stu.guardian}, November 2026 fee balance of ₹${stu.feeDue || stu.feeAmount} for ${stu.name} (${stu.classLevel} ${stu.batch}) is ready for payment at ERI ${stu.branch}.`
    );
    showToast(`Loaded individual WhatsApp fee reminder for ${stu.name}.`);
  };

  const handleRazorpayAction = async () => {
    if (!razorpayEnabled || !receiptStudent) {
      showToast('Online Razorpay payments are currently disabled (optional integration). Record counter payments above.');
      return;
    }
    setBusyAction(true);
    try {
      const amountInr = Math.max(1, receiptStudent.feeDue || receiptStudent.feeAmount);
      const res = await createRazorpayOrder({
        amountInr,
        receipt: `fee_${receiptStudent.rollNo || receiptStudent.id}`.slice(0, 38),
        notes: { studentId: receiptStudent.id, studentName: receiptStudent.name },
      });
      showToast(`Razorpay order ${res.order.id} created for ₹${amountInr.toLocaleString('en-IN')}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to initiate Razorpay order.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDispatchWhatsApp = async () => {
    setBusyAction(true);
    try {
      await dispatchWhatsAppMessage({ toPhone: reminderPhone, message: reminderBody });
      showToast(`WhatsApp reminder sent via Meta Cloud API to ${reminderRecipient}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'WhatsApp delivery unavailable.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <AdminLayout title="Fee Ledger & Automated Receipts" subtitle="Collect dues, generate digital receipts & send WhatsApp nudges">
      {/* 3 KPI Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">Total Collected (Ledger)</p>
          <p className="font-display text-2xl text-light-primary tabular-nums mt-1">
            ₹{totalCollected.toLocaleString('en-IN')}
          </p>
          <span className="text-[11px] text-success font-semibold">
            {students.filter((s) => s.feeStatus === 'Paid').length} Paid Receipts Synced
          </span>
        </div>
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">Pending Dues Across Branches</p>
          <p className="font-display text-2xl text-light-error tabular-nums mt-1">
            ₹{totalDue.toLocaleString('en-IN')}
          </p>
          <span className="text-[11px] text-light-error font-semibold">
            {students.filter((s) => s.feeStatus !== 'Paid').length} Accounts Outstanding
          </span>
        </div>
        <div className="rounded-xl bg-light-primary text-light-on-primary p-4 flex flex-col justify-between gap-3">
          <div>
            <p className="font-label text-xs text-light-primary-container">Automated WhatsApp Reminders</p>
            <p className="font-title text-sm font-bold mt-0.5">
              {selectedIds.length > 0
                ? `${selectedIds.length} Selected Accounts`
                : `${students.filter((s) => s.feeStatus !== 'Paid').length} Pending Parent Accounts`}
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleDispatchWhatsApp()}
            className="w-full py-2 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-xs font-bold hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
          >
            Send WhatsApp Reminder via Cloud API
          </button>
        </div>
      </section>

      {/* Fee Records Table */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-title text-base font-bold text-light-primary">Student-Wise Fee Records</h2>
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Paid', 'Partial', 'Unpaid'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-full font-label text-xs font-semibold cursor-pointer ${
                  statusFilter === st
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container text-light-on-surface-variant'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                <th className="py-2.5 pr-3">Sel</th>
                <th className="py-2.5 pr-3">Student</th>
                <th className="py-2.5 pr-3">Class / Branch</th>
                <th className="py-2.5 pr-3">Total Fee</th>
                <th className="py-2.5 pr-3">Due</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/40">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-light-surface-container-low/60">
                  <td className="py-3 pr-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() => toggleSelect(s.id)}
                    />
                  </td>
                  <td className="py-3 pr-3">
                    <p className="font-bold text-light-primary">{s.name}</p>
                    <p className="font-mono text-[10px] text-light-on-surface-variant">{s.rollNo}</p>
                  </td>
                  <td className="py-3 pr-3">
                    {s.classLevel} • {s.branch}
                  </td>
                  <td className="py-3 pr-3 font-mono tabular-nums">₹{s.feeAmount.toLocaleString('en-IN')}</td>
                  <td className="py-3 pr-3 font-mono tabular-nums text-light-error">
                    ₹{s.feeDue.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`px-2 py-0.5 rounded-full font-label text-[10px] font-semibold ${
                        s.feeStatus === 'Paid'
                          ? 'bg-success-container text-on-success-container'
                          : s.feeStatus === 'Partial'
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-light-error-container text-light-on-error-container'
                      }`}
                    >
                      {s.feeStatus}
                    </span>
                  </td>
                  <td className="py-3 text-right space-x-2">
                    {s.feeStatus !== 'Paid' && (
                      <button
                        type="button"
                        onClick={() => {
                          updateStudentFeeStatus(s.id, 'Paid');
                          setActiveReceiptId(s.id);
                          showToast(`Recorded manual counter payment for ${s.name} & updated Firestore audit.`);
                        }}
                        className="text-success font-semibold hover:underline cursor-pointer"
                      >
                        Record Counter Paid
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveReceiptId(s.id)}
                      className="text-light-secondary font-semibold hover:underline cursor-pointer"
                    >
                      Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() => openReminderFor(s.id)}
                      className="text-light-primary font-semibold hover:underline cursor-pointer"
                    >
                      Send Reminder
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Receipt Preview + Individual Reminder Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {receiptStudent && (
          <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-light-outline-variant/50 pb-4">
              <div className="flex items-center gap-3">
                <SafeImage
                  src={IMAGES.logo}
                  alt="ERI Logo"
                  className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 border border-light-outline-variant/40 shrink-0"
                  fallbackText="ERI"
                />
                <div>
                  <h3 className="font-display text-base text-light-primary">Digital Payment Receipt</h3>
                  <p className="font-mono text-xs text-light-secondary">
                    {receiptStudent.receiptNo || '#ERI-2026-8842'}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-xs font-bold">
                {receiptStudent.feeStatus}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Scholar Name</span>
                <span className="font-bold text-light-primary">{receiptStudent.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Roll No / Class</span>
                <span className="font-mono">
                  {receiptStudent.rollNo} • {receiptStudent.classLevel}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Campus</span>
                <span>{receiptStudent.branch}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Payment Mode</span>
                <span>{receiptStudent.paymentMethod || 'UPI'}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-light-outline-variant/40 text-sm font-bold text-light-primary">
                <span>Amount Paid</span>
                <span className="font-mono">₹{receiptStudent.feePaid.toLocaleString('en-IN')}</span>
              </div>
            </div>

            <div className="rounded-lg bg-light-surface-container border border-light-outline-variant/60 px-3 py-2 text-[11px] text-light-on-surface-variant">
              {razorpayEnabled ? (
                <>
                  Optional Razorpay online checkout is <strong>enabled</strong>. You can create a verified Razorpay order or record counter fees above.
                </>
              ) : (
                <>
                  Online Razorpay checkout is disabled by default (optional integration). Record offline/counter fees using{' '}
                  <strong>Record Counter Paid</strong> in the ledger above.
                </>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!razorpayEnabled || busyAction}
                title={razorpayEnabled ? 'Create Razorpay Fee Order' : 'Disabled unless RAZORPAY_ENABLED=true'}
                onClick={() => void handleRazorpayAction()}
                className={`min-h-[44px] rounded-lg font-label text-xs font-semibold border ${
                  razorpayEnabled
                    ? 'bg-light-primary text-light-on-primary border-light-primary hover:bg-light-secondary cursor-pointer'
                    : 'bg-light-surface-container text-light-outline border-light-outline-variant/60 cursor-not-allowed'
                }`}
              >
                {razorpayEnabled ? 'Create Razorpay Payment Order' : 'Razorpay Checkout (Disabled — Optional)'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[44px] rounded-lg border border-light-outline-variant text-light-primary font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
              >
                Print / Save Receipt PDF
              </button>
            </div>
          </section>
        )}

        <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-6 space-y-4">
          <h3 className="font-title text-base font-bold text-light-primary">Individual Fee Reminder Composer</h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-light-primary mb-1">Recipient</label>
              <input
                type="text"
                value={reminderRecipient}
                onChange={(e) => setReminderRecipient(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface"
              />
            </div>
            <div>
              <label className="block font-semibold text-light-primary mb-1">WhatsApp Message</label>
              <textarea
                rows={4}
                value={reminderBody}
                onChange={(e) => setReminderBody(e.target.value)}
                className="w-full p-3 rounded-lg border border-light-outline-variant bg-light-surface"
              />
            </div>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleDispatchWhatsApp()}
              className="w-full py-2.5 rounded-lg bg-success text-on-success font-label text-xs font-bold hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              Send Individual Reminder
            </button>
          </div>
        </section>
      </div>
    </AdminLayout>
  );
};
