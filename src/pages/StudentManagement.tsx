import React, { useEffect, useState } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import {
  approveAdminAdmission,
  convertEnquiryToAdmitted,
  dispatchWhatsAppMessage,
  rejectAdminAdmission,
  updateAdminStudent,
} from '../services/apiService';
import { AdmissionApplicationItem, AdmissionStatus, BranchId } from '../types';

type ManagementTab = 'directory' | 'admissions' | 'audit';

export const StudentManagement: React.FC = () => {
  const {
    students,
    addStudent,
    admissionApplications,
    serverAuditLogs,
    refreshAdminInbox,
    navigate,
    showToast,
  } = useApp();

  const [activeTab, setActiveTab] = useState<ManagementTab>('directory');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All Classes');
  const [batchFilter, setBatchFilter] = useState('All Batches');
  const [selectedId, setSelectedId] = useState(students[0]?.id || '');
  const [showAddModal, setShowAddModal] = useState(false);
  const [waBusy, setWaBusy] = useState(false);

  // Admin student edit form
  const [editBranch, setEditBranch] = useState<BranchId>('sobhan');
  const [editClass, setEditClass] = useState('Class 12');
  const [editBatch, setEditBatch] = useState('Bio-A');
  const [editSession, setEditSession] = useState('2026-27');
  const [editAdmissionStatus, setEditAdmissionStatus] = useState<AdmissionStatus>('Admitted');
  const [editSaving, setEditSaving] = useState(false);

  // Admissions queue filter & modals
  const [admissionFilter, setAdmissionFilter] = useState<string>('All');
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [rejectModalApp, setRejectModalApp] = useState<AdmissionApplicationItem | null>(null);
  const [rejectReason, setRejectReason] = useState('Document verification incomplete.');

  // Add student modal state
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState('Class 12');
  const [newBatch, setNewBatch] = useState('Bio-A');
  const [newBranch, setNewBranch] = useState<'Sobhan Branch' | 'Allalpatti Branch' | 'Global Online'>('Sobhan Branch');
  const [newGuardian, setNewGuardian] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const filtered = students.filter((s) => {
    const matchSearch =
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.rollNo.toLowerCase().includes(search.toLowerCase()) ||
      s.guardian.toLowerCase().includes(search.toLowerCase());
    const matchClass = classFilter === 'All Classes' || s.classLevel === classFilter;
    const matchBatch = batchFilter === 'All Batches' || s.batch === batchFilter;
    return matchSearch && matchClass && matchBatch;
  });

  const selectedStudent = students.find((s) => s.id === selectedId) || filtered[0] || students[0];

  useEffect(() => {
    if (!selectedStudent) return;
    setEditBranch(
      selectedStudent.branchId ||
        (selectedStudent.branch === 'Allalpatti Branch'
          ? 'allalpatti'
          : selectedStudent.branch === 'Global Online'
          ? 'online-global'
          : 'sobhan')
    );
    setEditClass(selectedStudent.classLevel || 'Class 12');
    setEditBatch(selectedStudent.batch || 'Bio-A');
    setEditSession(selectedStudent.academicSession || '2026-27');
    setEditAdmissionStatus(selectedStudent.admissionStatus || 'Admitted');
  }, [selectedStudent?.id]);

  const handleAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newGuardian.trim()) {
      showToast('Enter student name and guardian name.');
      return;
    }
    const id = `ERI-2026-${1050 + students.length}`;
    addStudent({
      id,
      rollNo: id,
      name: newName.trim(),
      classLevel: newClass,
      batch: newBatch,
      branch: newBranch,
      branchId:
        newBranch === 'Allalpatti Branch' ? 'allalpatti' : newBranch === 'Global Online' ? 'online-global' : 'sobhan',
      guardian: newGuardian.trim(),
      phone: newPhone.trim() || '+91 98352 00100',
      attendance: '100.0%',
      feeStatus: 'Paid',
      feeAmount: 2500,
      feePaid: 2500,
      feeDue: 0,
      paymentMethod: 'UPI',
      lastPaidDate: 'Today',
      receiptNo: `#ERI-2026-${8850 + students.length}`,
      admissionStatus: 'Admitted',
      accountStatus: 'active',
    });
    setSelectedId(id);
    setShowAddModal(false);
    setNewName('');
    setNewGuardian('');
    setNewPhone('');
    showToast(`Enrolled ${newName.trim()} (${id}).`);
  };

  const handleAdminSaveStudent = async (suspendOverride?: 'active' | 'suspended') => {
    if (!selectedStudent) return;
    setEditSaving(true);
    try {
      const targetAccountStatus =
        suspendOverride ||
        (editAdmissionStatus === 'Inactive' || editAdmissionStatus === 'Rejected' ? 'suspended' : 'active');
      const targetAdmissionStatus =
        suspendOverride === 'suspended'
          ? 'Inactive'
          : suspendOverride === 'active'
          ? 'Admitted'
          : editAdmissionStatus;

      await updateAdminStudent(selectedStudent.id, {
        branchId: editBranch,
        classId: editClass,
        batchId: editBatch,
        academicSession: editSession,
        admissionStatus: targetAdmissionStatus,
        accountStatus: targetAccountStatus,
      });
      await refreshAdminInbox();
      showToast(`Updated ${selectedStudent.name} (${selectedStudent.id}) and wrote audit log.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update student on server.');
    } finally {
      setEditSaving(false);
    }
  };

  const filteredAdmissions = admissionApplications.filter(
    (app) => admissionFilter === 'All' || app.admission_status === admissionFilter
  );

  const handleApproveApp = async (app: AdmissionApplicationItem) => {
    setBusyAppId(app.application_id);
    try {
      if (app.admission_status === 'New Enquiry') {
        const res = await convertEnquiryToAdmitted(app.application_id, {
          branchId: app.branch_id,
          classId: app.class_id || 'Class 12',
          batchId: app.batch_id || (app.branch_id === 'online-global' ? 'IGCSE-Global' : 'Bio-A'),
          academicSession: app.academic_session || '2026-27',
        });
        showToast(`Converted enquiry for ${app.full_name} → Admitted (${res.studentId}).`);
      } else {
        const res = await approveAdminAdmission(app.application_id, {
          branchId: app.branch_id,
          classId: app.class_id || 'Class 12',
          batchId: app.batch_id || (app.branch_id === 'online-global' ? 'IGCSE-Global' : 'Bio-A'),
          academicSession: app.academic_session || '2026-27',
        });
        showToast(`Approved admission for ${app.full_name} (${res.studentId}).`);
      }
      await refreshAdminInbox();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyAppId(null);
    }
  };

  const handleConfirmRejectApp = async () => {
    if (!rejectModalApp) return;
    setBusyAppId(rejectModalApp.application_id);
    try {
      await rejectAdminAdmission(rejectModalApp.application_id, rejectReason.trim() || 'Rejected by administrator');
      showToast(`Rejected application for ${rejectModalApp.full_name}.`);
      setRejectModalApp(null);
      await refreshAdminInbox();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyAppId(null);
    }
  };

  return (
    <AdminLayout
      title="Student & Admission Management"
      subtitle="Directory, admission approvals, batch assignments & audit logs"
    >
      {/* Top Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'directory', label: `Enrolled Directory (${students.length})` },
              { id: 'admissions', label: `Admission Queue (${admissionApplications.length})` },
              { id: 'audit', label: `Audit Trail (${serverAuditLogs.length})` },
            ] as { id: ManagementTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-4 min-h-[40px] rounded-lg font-label text-xs font-semibold cursor-pointer ${
                activeTab === t.id
                  ? 'bg-light-primary text-light-on-primary shadow-xs'
                  : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-primary hover:bg-light-surface-container'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="px-4 min-h-[40px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary inline-flex items-center gap-1.5 cursor-pointer"
        >
          <span className="material-symbols-outlined text-base">person_add</span>
          <span>Add Student</span>
        </button>
      </div>

      {/* ================================================================
          TAB 1: ENROLLED DIRECTORY + ADMIN EDIT FORM
          ================================================================ */}
      {activeTab === 'directory' && (
        <>
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by scholar name, roll no, or guardian..."
              className="min-h-[44px] px-3.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs min-w-52 flex-1 max-w-sm"
            />
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              <option>All Classes</option>
              <option>Class 12</option>
              <option>Class 11</option>
              <option>Class 10</option>
              <option>IGCSE 10</option>
              <option>IGCSE Grade 10</option>
            </select>
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              <option>All Batches</option>
              <option>Bio-A</option>
              <option>Bio-B</option>
              <option>Found-A</option>
              <option>IGCSE-Global</option>
              <option>Pending Batch</option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 sm:p-5 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                    <th className="py-2.5 pr-3">ID / Roll No</th>
                    <th className="py-2.5 pr-3">Student Name</th>
                    <th className="py-2.5 pr-3">Class / Batch</th>
                    <th className="py-2.5 pr-3">Branch</th>
                    <th className="py-2.5 pr-3">Admission</th>
                    <th className="py-2.5">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {filtered.map((s) => {
                    const active = selectedStudent?.id === s.id;
                    return (
                      <tr
                        key={s.id}
                        onClick={() => setSelectedId(s.id)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-light-primary-container/35' : 'hover:bg-light-surface-container-low'
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono text-[11px] text-light-secondary font-semibold">{s.rollNo}</td>
                        <td className="py-3 pr-3 font-bold text-light-primary">{s.name}</td>
                        <td className="py-3 pr-3">
                          {s.classLevel} • {s.batch}
                        </td>
                        <td className="py-3 pr-3 text-light-on-surface-variant">{s.branch}</td>
                        <td className="py-3 pr-3">
                          <span className="px-2 py-0.5 rounded-full bg-light-surface-container font-label text-[10px] font-semibold text-light-primary">
                            {s.admissionStatus || 'Admitted'}
                          </span>
                        </td>
                        <td className="py-3">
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
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            {/* Right Detail & Admin Edit Panel */}
            {selectedStudent && (
              <aside className="lg:col-span-4 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
                <div className="flex items-center gap-3.5 pb-4 border-b border-light-outline-variant/50">
                  <SafeImage
                    src={selectedStudent.avatar || IMAGES.studentAvatar}
                    alt={selectedStudent.name}
                    className="w-14 h-14 rounded-full object-cover border border-light-outline-variant shrink-0"
                    fallbackText={selectedStudent.name.slice(0, 2).toUpperCase()}
                  />
                  <div className="min-w-0">
                    <h2 className="font-title text-base font-bold text-light-primary truncate">
                      {selectedStudent.name}
                    </h2>
                    <p className="font-mono text-xs text-light-secondary">{selectedStudent.rollNo}</p>
                    <p className="text-xs text-light-on-surface-variant">
                      {selectedStudent.classLevel} • {selectedStudent.batch}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-light-on-surface-variant">Branch Campus</span>
                    <span className="font-semibold text-light-primary">{selectedStudent.branch}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-light-on-surface-variant">Parent / Guardian</span>
                    <span className="font-semibold text-light-primary">{selectedStudent.guardian}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-light-on-surface-variant">Contact</span>
                    <span className="font-mono text-light-primary">{selectedStudent.phone || selectedStudent.email}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-light-on-surface-variant">Fee Balance Due</span>
                    <span className="font-mono font-bold text-light-primary">
                      ₹{selectedStudent.feeDue.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* Admin Assignment & Status Controls */}
                <div className="pt-3 border-t border-light-outline-variant/50 space-y-2.5 text-xs">
                  <p className="font-label text-[11px] font-bold text-light-primary uppercase tracking-wider">
                    Admin Assignment &amp; Account Control
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Branch</label>
                      <select
                        value={editBranch}
                        onChange={(e) => setEditBranch(e.target.value as BranchId)}
                        className="w-full min-h-[40px] px-2 rounded-lg border border-light-outline-variant bg-light-surface"
                      >
                        <option value="sobhan">Sobhan HQ</option>
                        <option value="allalpatti">Allalpatti</option>
                        <option value="online-global">Online Global</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Admission Status</label>
                      <select
                        value={editAdmissionStatus}
                        onChange={(e) => setEditAdmissionStatus(e.target.value as AdmissionStatus)}
                        className="w-full min-h-[40px] px-2 rounded-lg border border-light-outline-variant bg-light-surface"
                      >
                        <option value="Pending Approval">Pending Approval</option>
                        <option value="Admitted">Admitted</option>
                        <option value="Rejected">Rejected</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Class</label>
                      <input
                        type="text"
                        value={editClass}
                        onChange={(e) => setEditClass(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Batch</label>
                      <input
                        type="text"
                        value={editBatch}
                        onChange={(e) => setEditBatch(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Academic Session</label>
                    <input
                      type="text"
                      value={editSession}
                      onChange={(e) => setEditSession(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={editSaving}
                      onClick={() => void handleAdminSaveStudent()}
                      className="min-h-[40px] rounded-lg bg-light-secondary text-light-on-secondary font-label font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {editSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                    <button
                      type="button"
                      disabled={editSaving}
                      onClick={() =>
                        void handleAdminSaveStudent(
                          selectedStudent.accountStatus === 'suspended' ? 'active' : 'suspended'
                        )
                      }
                      className="min-h-[40px] rounded-lg border border-light-error/50 text-light-error font-label font-semibold hover:bg-light-error-container/40 cursor-pointer disabled:opacity-60"
                    >
                      {selectedStudent.accountStatus === 'suspended' ? 'Reactivate' : 'Deactivate'}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('admin-fees')}
                    className="w-full min-h-[40px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary cursor-pointer"
                  >
                    Open Fee Ledger &amp; Receipt
                  </button>
                  <button
                    type="button"
                    disabled={waBusy}
                    onClick={async () => {
                      setWaBusy(true);
                      try {
                        await dispatchWhatsAppMessage({
                          toPhone: selectedStudent.phone,
                          message: `Education Revolution Institute Update for ${selectedStudent.name} (${selectedStudent.rollNo}): Attendance ${selectedStudent.attendance}, Fee status ${selectedStudent.feeStatus}.`,
                        });
                        showToast(`WhatsApp update sent to ${selectedStudent.guardian} (${selectedStudent.phone}).`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'WhatsApp dispatch failed.');
                      } finally {
                        setWaBusy(false);
                      }
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-light-outline-variant font-label text-xs font-semibold text-light-primary hover:bg-light-surface-container disabled:opacity-60 cursor-pointer"
                  >
                    {waBusy ? 'Sending WhatsApp...' : 'Send Parent WhatsApp Update'}
                  </button>
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      {/* ================================================================
          TAB 2: ADMISSION APPLICATIONS QUEUE (MODULE 6)
          ================================================================ */}
      {activeTab === 'admissions' && (
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-base font-bold text-light-primary">
              Admission Applications &amp; Website Enquiries
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {['All', 'New Enquiry', 'Pending Approval', 'Admitted', 'Rejected', 'Inactive'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAdmissionFilter(st)}
                  className={`px-3 min-h-[36px] rounded-full font-label text-xs font-semibold cursor-pointer ${
                    admissionFilter === st
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container text-light-on-surface-variant'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredAdmissions.length === 0 ? (
            <p className="text-xs text-light-on-surface-variant py-6 text-center">
              No admission records match this status filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                    <th className="py-2.5 pr-3">Applicant</th>
                    <th className="py-2.5 pr-3">Contact</th>
                    <th className="py-2.5 pr-3">Track / Class</th>
                    <th className="py-2.5 pr-3">Branch</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {filteredAdmissions.map((app) => (
                    <tr key={app.application_id} className="hover:bg-light-surface-container-low/50">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-light-primary">{app.full_name}</p>
                        <p className="font-mono text-[10px] text-light-on-surface-variant">
                          {app.student_id || app.application_id}
                        </p>
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px]">
                        {app.phone_e164 || app.email || '—'}
                      </td>
                      <td className="py-3 pr-3">
                        <p>{app.class_id}</p>
                        <p className="text-[11px] text-light-on-surface-variant">{app.subject}</p>
                      </td>
                      <td className="py-3 pr-3">{app.branch_id}</td>
                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container font-label text-[10px] font-semibold">
                          {app.admission_status}
                        </span>
                      </td>
                      <td className="py-3 text-right space-x-2">
                        {app.admission_status !== 'Admitted' && (
                          <button
                            type="button"
                            disabled={busyAppId === app.application_id}
                            onClick={() => void handleApproveApp(app)}
                            className="px-2.5 min-h-[34px] rounded bg-light-primary text-light-on-primary font-label font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {app.admission_status === 'New Enquiry' ? 'Convert → Admitted' : 'Approve'}
                          </button>
                        )}
                        {app.admission_status !== 'Rejected' && app.admission_status !== 'Admitted' && (
                          <button
                            type="button"
                            disabled={busyAppId === app.application_id}
                            onClick={() => {
                              setRejectModalApp(app);
                              setRejectReason('Seat/document verification incomplete.');
                            }}
                            className="px-2.5 min-h-[34px] rounded border border-light-error/50 text-light-error font-label font-semibold cursor-pointer disabled:opacity-60"
                          >
                            Reject
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ================================================================
          TAB 3: SERVER AUDIT LOGS
          ================================================================ */}
      {activeTab === 'audit' && (
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 sm:p-5 space-y-3 overflow-x-auto">
          <h2 className="font-title text-base font-bold text-light-primary">
            Security &amp; Admission Audit Trail
          </h2>
          {serverAuditLogs.length === 0 ? (
            <p className="text-xs text-light-on-surface-variant py-6 text-center">No audit events recorded yet.</p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {serverAuditLogs.map((log) => (
                  <tr key={log.log_id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-light-primary">{log.action}</td>
                    <td className="py-2.5 pr-3">
                      {log.actor_role} ({log.actor_uid})
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{log.target_path}</td>
                    <td className="py-2.5 text-light-on-surface-variant">{log.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {/* Reject Reason Modal */}
      {rejectModalApp && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface-container-lowest p-5 space-y-4 shadow-xl">
            <h3 className="font-display text-base text-light-primary">
              Reject Application — {rejectModalApp.full_name}
            </h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalApp(null)}
                className="px-4 min-h-[40px] rounded-lg border border-light-outline-variant text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAppId === rejectModalApp.application_id}
                onClick={() => void handleConfirmRejectApp()}
                className="px-4 min-h-[40px] rounded-lg bg-light-error text-light-on-error text-xs font-semibold cursor-pointer"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Student Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface-container-lowest p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg text-light-primary">Enroll New Scholar</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-light-outline hover:text-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={handleAddStudent} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Full Student Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Ishaan Verma"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Class</label>
                  <select
                    value={newClass}
                    onChange={(e) => setNewClass(e.target.value)}
                    className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant"
                  >
                    <option>Class 12</option>
                    <option>Class 11</option>
                    <option>Class 10</option>
                    <option>IGCSE 10</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Batch</label>
                  <select
                    value={newBatch}
                    onChange={(e) => setNewBatch(e.target.value)}
                    className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant"
                  >
                    <option>Bio-A</option>
                    <option>Bio-B</option>
                    <option>Found-A</option>
                    <option>IGCSE-Global</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Branch</label>
                <select
                  value={newBranch}
                  onChange={(e) =>
                    setNewBranch(e.target.value as 'Sobhan Branch' | 'Allalpatti Branch' | 'Global Online')
                  }
                  className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant"
                >
                  <option>Sobhan Branch</option>
                  <option>Allalpatti Branch</option>
                  <option>Global Online</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Guardian Name</label>
                  <input
                    type="text"
                    value={newGuardian}
                    onChange={(e) => setNewGuardian(e.target.value)}
                    placeholder="Parent name"
                    className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+91 98352..."
                    className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 min-h-[40px] rounded-lg border border-light-outline-variant font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 min-h-[40px] rounded-lg bg-light-primary text-light-on-primary font-semibold cursor-pointer"
                >
                  Confirm Enrollment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};
