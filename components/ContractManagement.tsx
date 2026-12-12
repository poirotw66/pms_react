import { downloadReceipt } from '../lib/receipt.ts';
import { Attachments } from './Attachments.tsx';
import { LeaseActions } from './LeaseActions.tsx';
import { annualIssue, annualTotal, editIssue, heldDeposit, removeReceipt, updateAnnualDefault } from '../lib/leases.ts';
import { rateAt } from '../lib/rentPeriods.ts';
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Contract, PaymentCycle, PaymentRecord } from '../types.ts';
import { useContracts, useTenants, useProperties } from '../contexts/DataContext.tsx';
import { Modal } from './common/Modal.tsx';
import { Input, Button, Select, FormGroup, Card } from './common/FormControls.tsx';
import { PlusIcon, EditIcon, DeleteIcon, ViewIcon, MoneyIcon, CalendarDaysIcon, BellAlertIcon, DEFAULT_CONTRACT, DocumentTextIcon } from '../constants.tsx';
import {
  calculateRentPeriods,
  getContractStatus,
  getOverduePeriods,
  hasMissingAnnualSchedule,
  isContractExpiringSoon,
} from '../lib/rentPeriods.ts';

import { localDate, startOfDay } from '../lib/dates.ts';
import { duplicateReceipts, recordPayment } from '../lib/payments.ts';

const ContractManagement: React.FC = () => {
  const [contracts, setContracts] = useContracts();
  const duplicateIds = React.useMemo(() => duplicateReceipts(contracts), [contracts]);
  const [tenants] = useTenants();
  const [properties] = useProperties();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  const [currentContract, setCurrentContract] = useState<Contract>(DEFAULT_CONTRACT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [currentPaymentRecord, setCurrentPaymentRecord] = useState<Partial<PaymentRecord>>({});
  const [editingPaymentRecordId, setEditingPaymentRecordId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'contractId' | 'startDate' | 'endDate' | 'rentAmount' | 'status'>('contractId');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    const target = contracts.find(c => c.id === searchParams.get('view'));
    if (target) {
      openViewModal(target);
      setSearchParams({}, {replace:true});
    } else if (searchParams.get('action') === 'add') {
      openModal();
      const newSearchParams = new URLSearchParams(searchParams);
      newSearchParams.delete('action');
      setSearchParams(newSearchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const getTenantName = (tenantId: string) => tenants.find(t => t.id === tenantId)?.name || 'N/A';
  const getPropertyAddress = (propertyId: string) => properties.find(p => p.id === propertyId)?.address || 'N/A';

  const paymentCycleOptions = Object.values(PaymentCycle).map(pc => ({ value: pc, label: pc }));

  // Format rent display based on payment cycle
  const formatRentDisplay = (contract: Contract): React.ReactNode => {
    const monthlyRent = rateAt(contract, localDate() < contract.endDate ? localDate() : contract.endDate);
    const cycle = contract.paymentCycle;

    switch (cycle) {
      case PaymentCycle.MONTHLY:
        return (
          <div className="flex items-baseline gap-2">
            <span className="text-white text-lg font-bold">${monthlyRent.toLocaleString()}</span>
            <span className="text-surface-400 text-sm">/ {cycle}</span>
          </div>
        );
      case PaymentCycle.QUARTERLY:
        const quarterlyAmount = monthlyRent * 3;
        return (
          <div className="space-y-2.5">
            <div className="flex items-baseline gap-2">
              <span className="text-white text-xl font-bold">${quarterlyAmount.toLocaleString()}</span>
              <span className="text-surface-400 text-sm">/ {cycle}</span>
            </div>
            <div className="text-xs text-surface-500 pt-1 border-t border-white/5">
              <span className="text-surface-400">月繳：</span>
              <span className="text-white">${monthlyRent.toLocaleString()}</span>
              <span className="text-surface-500"> × 3</span>
            </div>
          </div>
        );
      case PaymentCycle.SEMIANNUALLY:
        const semiannualAmount = monthlyRent * 6;
        return (
          <div className="space-y-2.5">
            <div className="flex items-baseline gap-2">
              <span className="text-white text-xl font-bold">${semiannualAmount.toLocaleString()}</span>
              <span className="text-surface-400 text-sm">/ {cycle}</span>
            </div>
            <div className="text-xs text-surface-500 pt-1 border-t border-white/5">
              <span className="text-surface-400">月繳：</span>
              <span className="text-white">${monthlyRent.toLocaleString()}</span>
              <span className="text-surface-500"> × 6</span>
            </div>
          </div>
        );
      case PaymentCycle.ANNUALLY:
        const hasDiscount = contract.annualDiscount || false;
        const annualAmount = annualTotal(contract);
        return (
          <div className="space-y-2.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-white text-xl font-bold">${annualAmount.toLocaleString()}</span>
              <span className="text-surface-400 text-sm">/ {cycle}</span>
              {hasDiscount && (
                <span className="text-primary-400 text-xs font-medium px-2 py-0.5 rounded-full bg-primary-500/10 border border-primary-500/20">
                  優惠半個月
                </span>
              )}
            </div>
            <div className="text-xs text-surface-500 pt-1 border-t border-white/5">
              <span className="text-surface-400">月繳：</span>
              <span className="text-white">${monthlyRent.toLocaleString()}</span>
              <span className="text-surface-500"> × {hasDiscount ? '11.5' : '12'}</span>
            </div>
          </div>
        );
      default:
        return (
          <div className="flex items-baseline gap-2">
            <span className="text-white text-lg font-bold">${monthlyRent.toLocaleString()}</span>
            <span className="text-surface-400 text-sm">/ {cycle}</span>
          </div>
        );
    }
  };

  const openModal = (contract?: Contract) => {
    if (contract?.settlement) return alert('已完成押金結算，請從詳情續約。');
    if (contract) {
      setCurrentContract(contract);
      setEditingId(contract.id);
    } else {
      // Set default payment due day based on payment cycle
      const defaultContract = {
        ...DEFAULT_CONTRACT,
        paymentRecords: [],
        paymentDueDay: 1, // Default to 1st of month
        annualPaymentDates: []
      };
      setCurrentContract(defaultContract);
      setEditingId(null);
    }
    setIsModalOpen(true);
  };

  const openViewModal = (contract: Contract) => {
    setCurrentContract(contract);
    setIsViewModalOpen(true);
  };

  const openPaymentModal = (contract: Contract, payment?: PaymentRecord) => {
    setCurrentContract(contract);
    if (payment) {
      setCurrentPaymentRecord(payment);
      setEditingPaymentRecordId(payment.id);
    } else {
      setCurrentPaymentRecord({
        paymentDate: localDate(),
        method: '轉帳',
        isConfirmed: false
      });
      setEditingPaymentRecordId(null);
    }
    setIsPaymentModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setIsViewModalOpen(false);
    setIsPaymentModalOpen(false);
    setCurrentContract(DEFAULT_CONTRACT);
    setEditingId(null);
    setCurrentPaymentRecord({});
    setEditingPaymentRecordId(null);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    if (['rentAmount', 'deposit', 'depositReturned'].includes(name)) {
      setCurrentContract(prev => updateAnnualDefault(prev, { ...prev, [name]: parseFloat(value) || 0 }));
    } else if (name === 'paymentDueDay') {
      const day = parseInt(value) || 1;
      setCurrentContract(prev => ({
        ...prev,
        [name]: Math.max(1, Math.min(31, day)) // Clamp between 1-31
      }));
    } else if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setCurrentContract(prev => updateAnnualDefault(prev, { ...prev, [name]: checked }));
    } else if (name === 'paymentCycle') {
      // When payment cycle changes, reset payment due config
      setCurrentContract(prev => ({
        ...prev,
        [name]: value as PaymentCycle,
        paymentDueDay: prev.paymentDueDay || 1,
        annualPaymentDates: value === PaymentCycle.ANNUALLY ? (prev.annualPaymentDates || []) : []
      }));
    } else {
      setCurrentContract(prev => ({ ...prev, [name]: value }));
    }
  };

  // Handle annual payment dates
  const handleAddAnnualPaymentDate = () => {
    setCurrentContract(prev => {
      const totalAnnualAmount = annualTotal(prev);
      const existingDates = prev.annualPaymentDates || [];
      const defaultAmount = existingDates.length === 0 ? totalAnnualAmount : Math.max(0, totalAnnualAmount - existingDates.reduce((sum, item) => sum + (item.amount || 0), 0));

      return {
        ...prev,
        annualPaymentDates: [...existingDates, { date: '', amount: defaultAmount }]
      };
    });
  };

  const handleRemoveAnnualPaymentDate = (index: number) => {
    setCurrentContract(prev => ({
      ...prev,
      annualPaymentDates: (prev.annualPaymentDates || []).filter((_, i) => i !== index)
    }));
  };

  const handleAnnualPaymentDateChange = (index: number, field: 'date' | 'amount', value: string | number) => {
    setCurrentContract(prev => {
      const schedules = [...(prev.annualPaymentDates || [])];
      if (!schedules[index]) {
        schedules[index] = { date: '', amount: 0 };
      }
      schedules[index] = {
        ...schedules[index],
        [field]: field === 'amount' ? (typeof value === 'number' ? value : parseFloat(value as string) || 0) : value
      };
      return { ...prev, annualPaymentDates: schedules };
    });
  };

  const handlePaymentRecordChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    setCurrentPaymentRecord(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : (name === 'amount' || name === 'periodNumber' ? (value ? Number(value) : undefined) : value)
    }));
  };

  const handleSavePaymentRecord = () => {
    const { paymentDate, amount, method, isConfirmed, periodNumber } = currentPaymentRecord;
    if (!paymentDate || !amount || (isConfirmed && paymentDate > localDate())) {
      return alert('請填寫正確的日期與金額。未來的款項請保留為待確認。');
    }
    let updatedContract: Contract;
    try {
      updatedContract = recordPayment(currentContract, {
        id: editingPaymentRecordId ?? crypto.randomUUID(), paymentDate, amount,
        attachments: currentPaymentRecord.attachments, method: method || '轉帳', isConfirmed: !!isConfirmed, periodNumber,
      });
    } catch (error) {
      return alert((error as Error).message);
    }
    if (currentContract.settlement && (editingPaymentRecordId || !isConfirmed || amount > outstanding || paymentDate < currentContract.settlement.date)) {
      return alert('已結算合約僅可在結算日後補收剩餘欠款，請勾選已確認。');
    }
    if (currentContract.settlement && calculateRentPeriods(updatedContract).reduce((sum,p)=>sum+p.balance,0) !== outstanding - amount) return alert('請指定仍有欠款的期別。');
    if (!setContracts(prev => prev.map(c => c.id === updatedContract.id ? updatedContract : c))) return;
    setIsPaymentModalOpen(false);
    setCurrentPaymentRecord({});
    setEditingPaymentRecordId(null);
    if (isViewModalOpen) setCurrentContract(updatedContract);
  };

  const removePaymentRecord = (contractId: string, paymentRecordId: string) => {
    const contractToUpdate = contracts.find(c => c.id === contractId);
    if (!contractToUpdate || !window.confirm('確定要移除此筆收款並重新計算待收金額嗎？')) return;

    const updatedContract = removeReceipt(contractToUpdate, paymentRecordId, '手動作廢');
    if (!setContracts(contracts.map(c => c.id === contractId ? updatedContract : c))) return;
    if (isViewModalOpen) setCurrentContract(updatedContract);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { startDate, endDate, rentAmount, deposit = 0, depositReturned = 0, annualPaymentDates } = currentContract;
    if (!startDate || endDate < startDate || !Number.isSafeInteger(rentAmount) || rentAmount <= 0) {
      return alert('請確認租期起訖日與每月租金。');
    }
    if (depositReturned > deposit || deposit < 0 || depositReturned < 0) return alert('退還金額不得超過已收押金。');
    if (currentContract.paymentCycle === PaymentCycle.ANNUALLY &&
        (!annualPaymentDates?.length || annualPaymentDates.some(a => !a.date || !Number.isSafeInteger(a.amount) || a.amount <= 0))) {
      return alert('請補齊年繳排程的收款日期及正整數金額。');
    }
    if (contracts.some(c => c.id !== editingId && c.contractInternalId.trim() === currentContract.contractInternalId.trim())) {
      return alert('合約編號已使用。');
    }
    const property = properties.find(p=>p.id===currentContract.propertyId);
    if (property?.finance?.status && property.finance.status !== '出租用' && endDate>=localDate()) return alert('請先將物件用途改為出租用。');
    const original = contracts.find(c => c.id === editingId);
    if (currentContract.renewedFrom && contracts.some(c => c.id !== editingId && c.renewedFrom === currentContract.renewedFrom)) {
      return alert('這份原始合約已有續約紀錄，請核對新約。');
    }
    const issue = editIssue(original, currentContract);
    if (issue) return alert(issue);
    if (original && original.paymentCycle === PaymentCycle.ANNUALLY && original.startDate <= localDate() &&
        !!original.annualDiscount !== !!currentContract.annualDiscount &&
        !confirm(`確定修正年繳優惠？每完整年度租金將改為 $${annualTotal(currentContract).toLocaleString()}。`)) return;
    const overlap = contracts.some(c => c.id !== editingId && c.propertyId === currentContract.propertyId &&
      c.startDate <= endDate && c.endDate >= startDate);
    if (overlap && !window.confirm('此物件已有租期重疊的合約。確認為合租或其他例外情形嗎？')) return;
    if (!currentContract.propertyId || !currentContract.tenantId) {
      alert("請選擇物件和承租人");
      return;
    }
    if (editingId) {
      if (!setContracts(contracts.map(c => c.id === editingId ? { ...currentContract, id: editingId } : c))) return;
    } else {
      if (!setContracts([...contracts, { ...currentContract, id: crypto.randomUUID(), paymentRecords: [] }])) return;
    }
    closeModal();
  };

  const handleDelete = (id: string) => {
    const contract = contracts.find(c => c.id === id);
    if (contract?.paymentRecords?.length || contract?.deposit || contract?.removedPayments?.length || contract?.settlement || contracts.some(c => c.renewedFrom === id)) return alert('請保留有收款或押金紀錄的合約，退租時可調整結束日期。');
    if (window.confirm('確定要刪除此合約嗎？')) {
      setContracts(contracts.filter(c => c.id !== id));
    }
  };

  const rentPeriods = React.useMemo(() => calculateRentPeriods(currentContract), [currentContract]);
  const outstanding = getOverduePeriods(currentContract).reduce((sum, period) => sum + period.balance, 0);

  // Memoize contract status to avoid recalculating on every render
  const contractStatusCache = React.useMemo(() => {
    const cache = new Map<string, { label: string; badge: string }>();
    contracts.forEach(contract => {
      try {
        cache.set(contract.id, getContractStatus(contract));
      } catch (error) {
        console.error('Error calculating contract status:', error);
        cache.set(contract.id, { label: '錯誤', badge: 'badge-danger' });
      }
    });
    return cache;
  }, [contracts]);

  // Filter contracts
  const filteredContracts = contracts.filter(contract =>
    contract.contractInternalId.toLowerCase().includes(searchTerm.toLowerCase()) ||
    getTenantName(contract.tenantId).toLowerCase().includes(searchTerm.toLowerCase()) ||
    getPropertyAddress(contract.propertyId).toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Sort contracts
  const sortedContracts = [...filteredContracts].sort((a, b) => {
    let comparison = 0;

    switch (sortBy) {
      case 'contractId':
        comparison = a.contractInternalId.localeCompare(b.contractInternalId, 'zh-TW');
        break;
      case 'startDate':
        comparison = new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
        break;
      case 'endDate':
        comparison = new Date(a.endDate).getTime() - new Date(b.endDate).getTime();
        break;
      case 'rentAmount':
        comparison = a.rentAmount - b.rentAmount;
        break;
      case 'status':
        const statusA = contractStatusCache.get(a.id) || getContractStatus(a);
        const statusB = contractStatusCache.get(b.id) || getContractStatus(b);
        comparison = statusA.label.localeCompare(statusB.label, 'zh-TW');
        break;
    }

    return sortOrder === 'asc' ? comparison : -comparison;
  });

  const handleSort = (field: typeof sortBy) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  return (
    <div className="p-6 lg:p-8">
      {duplicateIds.size > 0 && (
        <p role="alert" className="alert-warning p-4 rounded-xl mb-4 text-warning-400">
          有 {duplicateIds.size} 筆收款出現在多份合約，請在合約詳情核對標示的款項。原紀錄與金額仍保留。
        </p>
      )}
      {[...duplicateIds].map(id => {
        const owners = contracts.filter(c => c.paymentRecords.some(p=>p.id===id));
        return <section key={id} className="glass-card p-4 mb-4 rounded-xl space-y-2 text-sm">
          <p>請依收據選擇要保留的合約，其他副本會移入作廢紀錄。</p>
          {owners.map(c => {
            const r = c.paymentRecords.find(p=>p.id===id)!;
            return <div className="flex flex-wrap gap-2 items-center justify-between" key={c.id}>
              {c.contractInternalId} · {getTenantName(c.tenantId)} · {r.paymentDate} · ${r.amount.toLocaleString()}
              <Button size="sm" variant="outline" onClick={()=>{
                if (!confirm(`僅保留合約 ${c.contractInternalId} 的這筆款項，作廢另外 ${owners.length-1} 筆？`)) return;
                try {
                  setContracts(contracts.map(x=>owners.includes(x) && x!==c ? removeReceipt(x,id,'重複收款，保留於 '+c.contractInternalId) : x));
                } catch (err) { alert((err as Error).message); }
              }}>保留此筆</Button>
            </div>;
          })}
        </section>;
      })}
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center mb-6">
        <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              placeholder="搜尋合約..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-surface-800/50 border border-white/10 rounded-xl text-white placeholder-surface-500 focus:outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
            />
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
            </svg>
          </div>

          <Select
            label="排序方式"
            name="sortBy"
            value={sortBy}
            onChange={(e) => {
              const newSortBy = e.target.value as typeof sortBy;
              handleSort(newSortBy);
            }}
            options={[
              { value: 'contractId', label: '合約編號' },
              { value: 'startDate', label: '起始日期' },
              { value: 'endDate', label: '結束日期' },
              { value: 'rentAmount', label: '租金金額' },
              { value: 'status', label: '狀態' }
            ]}
          />
        </div>

        <Button onClick={() => openModal()} variant="primary" icon={<PlusIcon className="w-4 h-4" />}>
          新增合約
        </Button>
      </div>

      {/* Table Card */}
      <Card padding="none" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="modern-table w-full">
            <thead>
              <tr>
                <th
                  className="px-6 py-4 text-left text-xs font-semibold text-surface-400 uppercase tracking-wider cursor-pointer hover:text-primary-400 transition-colors select-none"
                  onClick={() => handleSort('contractId')}
                >
                  <div className="flex items-center gap-2">
                    <span>合約編號</span>
                    {sortBy === 'contractId' && (
                      <span className="text-primary-500">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                    )}
                  </div>
                </th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-surface-400 uppercase tracking-wider hidden lg:table-cell">物件</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-surface-400 uppercase tracking-wider">承租人</th>
                <th
                  className="px-6 py-4 text-left text-xs font-semibold text-surface-400 uppercase tracking-wider hidden md:table-cell cursor-pointer hover:text-primary-400 transition-colors select-none"
                  onClick={() => handleSort('startDate')}
                >
                  <div className="flex items-center gap-2">
                    <span>合約期間</span>
                    {sortBy === 'startDate' && (
                      <span className="text-primary-500">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                    )}
                  </div>
                </th>
                <th
                  className="px-6 py-4 text-left text-xs font-semibold text-surface-400 uppercase tracking-wider cursor-pointer hover:text-primary-400 transition-colors select-none"
                  onClick={() => handleSort('status')}
                >
                  <div className="flex items-center gap-2">
                    <span>狀態</span>
                    {sortBy === 'status' && (
                      <span className="text-primary-500">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                    )}
                  </div>
                </th>
                <th className="px-6 py-4 text-right text-xs font-semibold text-surface-400 uppercase tracking-wider">操作</th>
              </tr>
            </thead>
            <tbody>
              {sortedContracts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-16 text-center">
                    <div className="flex flex-col items-center">
                      <div className="w-16 h-16 rounded-full bg-surface-800 flex items-center justify-center mb-4">
                        <DocumentTextIcon className="w-8 h-8 text-surface-600" />
                      </div>
                      <p className="text-surface-400 mb-1">尚無合約資料</p>
                      <p className="text-xs text-surface-500">點擊「新增合約」按鈕開始</p>
                    </div>
                  </td>
                </tr>
              ) : (
                sortedContracts.map((contract, index) => {
                  const status = contractStatusCache.get(contract.id) || getContractStatus(contract);
                  return (
                    <tr
                      key={contract.id}
                      className="group animate-fade-in"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center">
                            <DocumentTextIcon className="w-5 h-5 text-white" />
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">{contract.contractInternalId}</p>
                            <p className="text-xs text-surface-500">${rateAt(contract, localDate()).toLocaleString()}/月</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-surface-400 hidden lg:table-cell max-w-xs truncate" title={getPropertyAddress(contract.propertyId)}>
                        {getPropertyAddress(contract.propertyId)}
                      </td>
                      <td className="px-6 py-4 text-sm text-surface-400">
                        {getTenantName(contract.tenantId)}
                      </td>
                      <td className="px-6 py-4 text-sm text-surface-400 hidden md:table-cell">
                        <div className="flex items-center gap-2">
                          <CalendarDaysIcon className="w-4 h-4 text-surface-500" />
                          <span>{contract.startDate} ~ {contract.endDate}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                        {annualIssue(contract) && <span className="badge badge-warning">排程待核對</span>}
                        {contract.settlement && <span className="badge badge-info">押金已結算</span>}
                        {contract.paymentRecords?.some(r => duplicateIds.has(r.id)) && <span className="badge badge-danger">跨合約重複</span>}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openViewModal(contract)}
                            className="icon-btn icon-btn-primary"
                            title="查看"
                          >
                            <ViewIcon className="w-4 h-4 text-surface-400" />
                          </button>
                          <button
                            onClick={() => openModal(contract)}
                            className="icon-btn icon-btn-primary"
                            title="編輯"
                          >
                            <EditIcon className="w-4 h-4 text-surface-400" />
                          </button>
                          <button
                            onClick={() => handleDelete(contract.id)}
                            className="icon-btn icon-btn-danger"
                            title="刪除"
                          >
                            <DeleteIcon className="w-4 h-4 text-surface-400" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {sortedContracts.length > 0 && (
          <div className="px-6 py-4 border-t border-white/5 flex items-center justify-between">
            <p className="text-sm text-surface-500">
              共 <span className="text-white font-medium">{sortedContracts.length}</span> 筆資料
            </p>
          </div>
        )}
      </Card>

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <Modal drawer isOpen={isModalOpen} onClose={closeModal} title={editingId ? '編輯合約' : '新增合約'} size="xl">
          <form onSubmit={handleSubmit} className="space-y-2">
            <FormGroup title="合約基本資訊">
              <Input
                label="合約編號"
                name="contractInternalId"
                value={currentContract.contractInternalId}
                onChange={handleInputChange}
                placeholder="請輸入合約編號"
                required
              />
              <Select
                label="物件"
                name="propertyId"
                value={currentContract.propertyId}
                onChange={handleInputChange}
                options={properties.map(p => ({ value: p.id, label: `${p.propertyInternalId} - ${p.address}` }))}
                required
              />
              <Select
                label="承租人"
                name="tenantId"
                value={currentContract.tenantId}
                onChange={handleInputChange}
                options={tenants.map(t => ({ value: t.id, label: t.name }))}
                required
              />
            </FormGroup>

            <FormGroup title="合約期間">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="起始日期"
                  name="startDate"
                  type="date"
                  value={currentContract.startDate}
                  onChange={handleInputChange}
                  required
                />
                <Input
                  label="結束日期"
                  name="endDate" min={currentContract.startDate}
                  type="date"
                  value={currentContract.endDate}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </FormGroup>

            <Input name="handover" label="入住點交紀錄" value={currentContract.handover ?? ''} onChange={handleInputChange}/>
            <Input name="evidence" type="url" pattern="https://.+" label="合約或照片連結（限私人分享）" value={currentContract.evidence ?? ''} onChange={handleInputChange}/>
            <Attachments items={currentContract.attachments} title="合約 PDF" change={attachments=>setCurrentContract(c=>({...c,attachments}))}/>
            {currentContract.renewedFrom && <p className="text-warning-400 text-sm mb-4">續約會建立新合約。舊押金留在原合約，請勿重複登錄。</p>}
            <FormGroup title="租金資訊">
              {editingId && <p className="text-xs text-surface-400 mb-3">已生效的合約請從詳情設定調租，年繳請以續約調整下期租金。</p>}
              <Input
                label="每月租金 (NT$)" min="1"
                name="rentAmount"
                type="number"
                value={currentContract.rentAmount}
                onChange={handleInputChange}
                placeholder="請輸入租金金額"
                required
              />
              <Select
                label="繳費週期"
                name="paymentCycle"
                value={currentContract.paymentCycle}
                onChange={handleInputChange}
                options={paymentCycleOptions}
                required
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="已收押金 (NT$)" name="deposit" type="number" min="0" value={currentContract.deposit ?? ''} onChange={handleInputChange} />
                <Input label="已退押金 (NT$)" name="depositReturned" type="number" min="0" max={currentContract.deposit ?? 0} value={currentContract.depositReturned ?? ''} onChange={handleInputChange} />
              </div>
              {/* Payment Due Date Configuration */}
              {currentContract.paymentCycle !== PaymentCycle.ANNUALLY && (
                <div>
                  <div className="flex items-center gap-3">
                    <Input
                      label="收款日期"
                      name="paymentDueDay"
                      type="number"
                      value={currentContract.paymentDueDay || 1}
                      onChange={handleInputChange}
                      placeholder="1"
                      min="1"
                      max="31"
                      className="w-24"
                      required
                    />
                    <span className="text-sm text-surface-400 mt-6">
                      {currentContract.paymentCycle === PaymentCycle.MONTHLY && '號（每月）'}
                      {currentContract.paymentCycle === PaymentCycle.QUARTERLY && '號（每季第一個月）'}
                      {currentContract.paymentCycle === PaymentCycle.SEMIANNUALLY && '號（每半年第一個月）'}
                    </span>
                  </div>
                  <p className="text-xs text-surface-500 mt-1">
                    依起租日切期。收款日限於該期內，超過月底取月底。末期不足一個月時依該租月天數比例計算，四捨五入至元。
                  </p>
                </div>
              )}

              {currentContract.paymentCycle === PaymentCycle.ANNUALLY && (
                <>
                  <div>
                    <div className="space-y-3">
                      {(currentContract.annualPaymentDates || []).map((schedule, index) => (
                        <div key={index} className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
                          <div className="flex items-center justify-between mb-3">
                            <label className="text-sm font-medium text-surface-300">
                              預期收款日期 {index + 1}
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveAnnualPaymentDate(index)}
                              className="icon-btn icon-btn-danger !w-8 !h-8"
                              title="刪除此日期"
                            >
                              <DeleteIcon className="w-4 h-4 text-surface-400" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Input
                              label="收款日期"
                              type="date"
                              value={schedule?.date || ''}
                              onChange={(e) => handleAnnualPaymentDateChange(index, 'date', e.target.value)}
                              placeholder="選擇日期"
                              required
                            />
                            <Input
                              label="收款金額 (NT$)"
                              type="number"
                              value={schedule?.amount || 0}
                              onChange={(e) => handleAnnualPaymentDateChange(index, 'amount', parseFloat(e.target.value) || 0)}
                              placeholder="請輸入金額"
                              required
                            />
                          </div>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleAddAnnualPaymentDate}
                        icon={<PlusIcon className="w-4 h-4" />}
                        size="sm"
                      >
                        新增收款日期
                      </Button>
                    </div>
                    <p className="text-xs text-surface-500 mt-2">
                      {annualIssue(currentContract) && <strong className="block text-warning-400">{annualIssue(currentContract)}</strong>}
                      年繳可設定多筆預期收款日期，每筆包含日期和金額，例如：1月15日 $60,000、7月15日 $60,000
                    </p>
                  </div>

                  <div className="mb-4">
                    <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl bg-surface-800/50 border border-white/5 hover:border-primary-500/30 transition-colors">
                      <input
                        type="checkbox"
                        name="annualDiscount"
                        checked={currentContract.annualDiscount || false}
                        onChange={handleInputChange}
                        className="w-5 h-5 rounded border-white/20 bg-surface-800 text-primary-500 focus:ring-primary-500 focus:ring-offset-0"
                      />
                      <div>
                        <p className="text-sm font-medium text-white">年繳優惠</p>
                        <p className="text-xs text-surface-500">優惠半個月租金（年繳金額 = 月租金 × 11.5）</p>
                      </div>
                    </label>
                  </div>
                </>
              )}
            </FormGroup>

            <div className="p-4 rounded-xl bg-info-500/10 border border-info-500/20">
              <p className="text-xs text-info-400">💡 合約到期提醒與租金收款提醒將根據合約期間與週期自動判斷</p>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/5">
              <Button type="button" variant="ghost" onClick={closeModal}>取消</Button>
              <Button type="submit" variant="primary">{editingId ? '儲存變更' : '新增合約'}</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* View Modal */}
      {isViewModalOpen && currentContract && (
        <Modal isOpen={isViewModalOpen} onClose={closeModal} title={`合約詳情: ${currentContract.contractInternalId}`} size="2xl">
          <div className="space-y-6">
            {/* Contract Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
                <p className="text-xs text-surface-500 mb-1">物件地址</p>
                <p className="text-sm font-medium text-white">{getPropertyAddress(currentContract.propertyId)}</p>
              </div>
              <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
                <p className="text-xs text-surface-500 mb-1">承租人</p>
                <p className="text-sm font-medium text-white">{getTenantName(currentContract.tenantId)}</p>
              </div>
              <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
                <p className="text-xs text-surface-500 mb-1">合約期間</p>
                <p className="text-sm font-medium text-white">{currentContract.startDate} 至 {currentContract.endDate}</p>
              </div>
              <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
                <p className="text-xs text-surface-500 mb-2">租金</p>
                <div className="text-sm">{formatRentDisplay(currentContract)}</div>
              </div>
            </div>

            <p className="text-sm text-surface-300">已收押金 ${(currentContract.deposit ?? 0).toLocaleString()} · 已退 ${(currentContract.depositReturned ?? 0).toLocaleString()} · 尚持有 ${heldDeposit(currentContract).toLocaleString()}</p>
            <Attachments items={currentContract.attachments}/>
            <LeaseActions contract={currentContract} duplicate={currentContract.paymentRecords.some(r=>duplicateIds.has(r.id))}
              save={next=>{
                if (!setContracts(contracts.map(c=>c.id===next.id ? next : c))) return false;
                setCurrentContract(next);
                return true;
              }}
              startRenewal={next=>{ closeModal(); openModal(next); setEditingId(null); }}/>
            {/* Status Alerts */}
            {isContractExpiringSoon(currentContract.endDate) && (
              <div className="alert-warning p-4 rounded-xl flex items-center gap-3">
                <CalendarDaysIcon className="w-5 h-5 text-warning-400" />
                <p className="text-sm text-warning-400">合約即將在30天內到期，請注意續約事宜</p>
              </div>
            )}
            {outstanding > 0 && (
              <div className="alert-danger p-4 rounded-xl flex items-center gap-3">
                <BellAlertIcon className="w-5 h-5 text-danger-400" />
                <p className="text-sm text-danger-400">到期未收 ${outstanding.toLocaleString()}</p>
              </div>
            )}

            {/* Rent Periods Status - Show for all payment cycles */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-sm font-semibold text-primary-400 flex items-center gap-2">
                  <span className="w-1 h-4 bg-primary-500 rounded-full"></span>
                  每期租金狀態
                </h4>
                <Button onClick={() => openPaymentModal(currentContract)} size="sm" variant="outline" icon={<MoneyIcon className="w-4 h-4" />}>
                  新增收款
                </Button>
              </div>

              {(() => {

                if (rentPeriods.length === 0) {
                  // 年繳的期數完全由收款排程決定，沒設定就算不出任何一期，
                  // 這裡明確指出原因與下一步，而不是只顯示「尚無資料」。
                  if (hasMissingAnnualSchedule(currentContract)) {
                    return (
                      <div className="p-6 rounded-xl bg-warning-500/10 border border-warning-500/20">
                        <p className="text-sm font-medium text-warning-400 mb-1">尚未設定年繳收款排程</p>
                        <p className="text-xs text-surface-300">
                          年繳合約的每期租金由「預期收款日期 + 金額」決定。
                          請點選「編輯」為這份合約新增至少一筆收款排程，系統才能計算應收與逾期狀態。
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="p-8 rounded-xl bg-surface-800/30 border border-white/5 text-center">
                      <p className="text-surface-400 text-sm">尚無租金期間資料</p>
                    </div>
                  );
                }

                return (
                  <div className="overflow-x-auto rounded-xl border border-white/5 mb-6">
                    <table className="modern-table w-full">
                      <thead>
                        <tr>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">期數</th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">期間</th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">應收日</th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">金額</th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">狀態</th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">收款日期</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rentPeriods.map((period) => {
                          const formatDate = (date: Date): string => {
                            const year = date.getFullYear();
                            const month = String(date.getMonth() + 1).padStart(2, '0');
                            const day = String(date.getDate()).padStart(2, '0');
                            return `${year}-${month}-${day}`;
                          };

                          const partial = !period.isPaid && period.allocations.length > 0;
                          const due = startOfDay(new Date()) >= period.dueDate;
                          const statusLabel = period.isPaid ? '已繳交' : partial ? '部分收款' : due ? '待收款' : '未到時間';
                          const statusBadge = period.isPaid ? 'badge-success' : due ? 'badge-warning' : 'badge-info';

                          return (
                            <tr key={period.periodNumber}>
                              <td className="px-4 py-3 text-sm text-surface-300">第 {period.periodNumber} 期</td>
                              <td className="px-4 py-3 text-sm text-surface-300">
                                {formatDate(period.startDate)} ~ {formatDate(period.endDate)}
                              </td>
                              <td className="px-4 py-3 text-sm text-surface-300">{formatDate(period.dueDate)}</td>
                              <td className="px-4 py-3 text-sm text-white font-medium">${period.amount.toLocaleString()}
                                <p className="text-xs text-surface-300">已收 ${(period.amount - period.balance).toLocaleString()} · 待收 ${period.balance.toLocaleString()}</p>
                              </td>
                              <td className="px-4 py-3">
                                <span className={`badge ${statusBadge}`}>
                                  {statusLabel}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-sm text-surface-400">
                                {period.allocations.map(a => a.payment.paymentDate).join('、') || '-'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Payment Records */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-sm font-semibold text-primary-400 flex items-center gap-2">
                  <span className="w-1 h-4 bg-primary-500 rounded-full"></span>
                  租金收款記錄
                </h4>
                <Button onClick={() => openPaymentModal(currentContract)} size="sm" variant="outline" icon={<MoneyIcon className="w-4 h-4" />}>
                  新增收款
                </Button>
              </div>

              {(currentContract.paymentRecords || []).length === 0 ? (
                <div className="p-8 rounded-xl bg-surface-800/30 border border-white/5 text-center">
                  <MoneyIcon className="w-10 h-10 text-surface-600 mx-auto mb-3" />
                  <p className="text-surface-400 text-sm">尚無收款記錄</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-white/5">
                  <table className="modern-table w-full">
                    <thead>
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">收款日期</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">金額</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">方式</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-surface-400">狀態</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-surface-400">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(currentContract.paymentRecords || []).map(pr => {
                        const matchedPeriods = rentPeriods.filter(p => p.allocations.some(a => a.payment.id === pr.id));
                        const applied = matchedPeriods.flatMap(p => p.allocations).reduce((sum, a) => sum + (a.payment.id === pr.id ? a.amount : 0), 0);
                        const unallocated = pr.isConfirmed ? pr.amount - applied : 0;
                        return (
                          <tr key={pr.id}>
                            <td className="px-4 py-3 text-sm text-surface-300">{pr.paymentDate}</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col gap-1">
                                <span className="text-sm text-white font-medium">${pr.amount?.toLocaleString() ?? '待核對'}</span>
                                {matchedPeriods.length > 0 && (
                                  <span className="text-xs text-surface-500">
                                    {matchedPeriods.length === 1 ? (
                                      <>對應第 {matchedPeriods[0].periodNumber} 期</>
                                    ) : (
                                      <>對應第 {matchedPeriods.map(p => p.periodNumber).sort((a, b) => a - b).join('、')} 期（共 {matchedPeriods.length} 期）</>
                                    )}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-sm text-surface-400">{pr.method}
                              <Attachments items={pr.attachments}/>
                              {pr.isConfirmed && !pr.depositOffset && !duplicateIds.has(pr.id) && pr.paymentDate<=localDate() &&
                                <button className="block text-primary-400 py-2 whitespace-nowrap"
                                  onClick={()=>downloadReceipt(currentContract,pr,getTenantName(currentContract.tenantId),getPropertyAddress(currentContract.propertyId),matchedPeriods.map(p=>p.periodNumber))}>收據 PDF ↓</button>}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col gap-1">
                                <span className={`badge ${pr.isConfirmed ? 'badge-success' : 'badge-warning'}`}>
                                  {pr.isConfirmed ? '已確認' : '待確認'}
                                </span>
                                {duplicateIds.has(pr.id) && <span className="badge badge-danger">跨合約重複，請核對</span>}
                                {unallocated > 0 && <span className="badge badge-warning">未分攤 ${unallocated.toLocaleString()}</span>}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  disabled={!!currentContract.settlement || pr.depositOffset} onClick={() => openPaymentModal(currentContract, pr)}
                                  className="icon-btn icon-btn-primary !w-8 !h-8"
                                  title="編輯"
                                >
                                  <EditIcon className="w-3.5 h-3.5 text-surface-400" />
                                </button>
                                <button
                                  disabled={!!currentContract.settlement || pr.depositOffset} onClick={() => removePaymentRecord(currentContract.id, pr.id)}
                                  className="icon-btn icon-btn-danger !w-8 !h-8"
                                  title="刪除"
                                >
                                  <DeleteIcon className="w-3.5 h-3.5 text-surface-400" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/5">
              <Button variant="ghost" onClick={closeModal}>關閉</Button>
              <Button variant="primary" onClick={() => { closeModal(); openModal(currentContract); }}>
                <EditIcon className="w-4 h-4" />
                編輯合約
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Payment Modal */}
      {isPaymentModalOpen && currentContract && (
        <Modal drawer isOpen={isPaymentModalOpen} onClose={() => setIsPaymentModalOpen(false)} title={editingPaymentRecordId ? "編輯收款記錄" : "新增收款記錄"} size="md">
          <div className="space-y-4">
            <p className="text-sm text-surface-300">
              請勾選「已確認收款」才會扣抵。自動分攤優先抵當期，再補最早欠款及預繳。年繳自動比對應收日前後 30 天內的排程。
            </p>
            <Select label="指定抵扣期別" name="periodNumber" value={currentPaymentRecord.periodNumber ?? ''}
              options={rentPeriods.map(p => ({ value: p.periodNumber, label: `第 ${p.periodNumber} 期 · ${localDate(p.dueDate)}` }))}
              onChange={handlePaymentRecordChange} hint="留空自動分攤。指定期別後，超額款會保留為未分攤。" />
            <Input
              label="收款日期"
              type="date"
              name="paymentDate"
              value={currentPaymentRecord.paymentDate || ''}
              onChange={handlePaymentRecordChange}
              required
            />
            <Input
              label="收款金額 (NT$)"
              type="number"
              name="amount" min="1"
              value={currentPaymentRecord.amount == null ? '' : String(currentPaymentRecord.amount)}
              onChange={handlePaymentRecordChange}
              placeholder="請輸入金額"
              required
            />
            <Select
              label="支付方式"
              name="method"
              value={currentPaymentRecord.method || '轉帳'}
              onChange={handlePaymentRecordChange}
              options={[
                { value: '轉帳', label: '轉帳' },
                { value: '現金', label: '現金' },
                { value: '信用卡', label: '信用卡' },
                { value: '支票', label: '支票' },
                { value: '其他', label: '其他' }
              ]}
            />

            <Attachments items={currentPaymentRecord.attachments} title="收款憑證" change={attachments=>setCurrentPaymentRecord(r=>({...r,attachments}))}/>
            <label className="flex items-center gap-3 cursor-pointer p-4 rounded-xl bg-surface-800/50 border border-white/5 hover:border-primary-500/30 transition-colors">
              <input
                type="checkbox"
                name="isConfirmed"
                checked={currentPaymentRecord.isConfirmed || false}
                onChange={handlePaymentRecordChange}
                className="w-5 h-5 rounded border-white/20 bg-surface-800 text-primary-500 focus:ring-primary-500 focus:ring-offset-0"
              />
              <div>
                <p className="text-sm font-medium text-white">已確認收款</p>
                <p className="text-xs text-surface-500">勾選表示已確認款項入帳</p>
              </div>
            </label>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/5">
              <Button variant="ghost" onClick={() => setIsPaymentModalOpen(false)}>取消</Button>
              <Button variant="primary" onClick={handleSavePaymentRecord}>
                {editingPaymentRecordId ? "儲存更新" : "新增記錄"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default ContractManagement;
