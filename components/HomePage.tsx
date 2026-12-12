import { TaskCenter } from './TaskCenter.tsx';
import { annualIssue, heldDeposit } from '../lib/leases.ts';
import { summarize } from '../lib/portfolio.ts';
import { duplicateReceipts } from '../lib/payments.ts';
import { localDate, startOfDay, daysBetween } from '../lib/dates.ts';

import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData, useTenants, useProperties, useContracts, useRepairRequests } from '../contexts/DataContext.tsx';
import { RepairRequestStatus, Page } from '../types.ts';
import { NAV_ITEMS, CalendarDaysIcon, BuildingOfficeIcon, UsersIcon, WrenchScrewdriverIcon, DocumentTextIcon, PlusIcon, ExclamationTriangleIcon } from '../constants.tsx';
import { getOverduePeriods, calculateRentPeriods } from '../lib/rentPeriods.ts';

// Chevron Right Icon
const ChevronRightIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
  </svg>
);

const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const { data, storageMode, isLoading, pendingSyncKeys, error, shared } = useData();
  const [contracts] = useContracts();
  const [tenants] = useTenants();
  const [properties] = useProperties();
  const [repairRequests] = useRepairRequests();
  
  const getTenantName = (tenantId: string) => tenants.find(t => t.id === tenantId)?.name || 'N/A';
  const getPropertyAddress = (propertyId: string) => properties.find(p => p.id === propertyId)?.address || 'N/A';

  const EXPIRY_THRESHOLD_DAYS = 90;

  const [day, setDay] = React.useState(() => localDate());
  React.useEffect(() => {
    const id = window.setInterval(() => setDay(localDate()), 60000);
    return () => window.clearInterval(id);
  }, []);
  const today = useMemo(() => startOfDay(day), [day]);
  const totals = useMemo(() => summarize(data, today), [data, today]);
  const duplicates = useMemo(() => duplicateReceipts(contracts), [contracts]);

  // 即將到期的合約
  const expiringContracts = useMemo(() => {
    return contracts
      .filter(contract => {
        if (!contract.endDate || contracts.some(next=>next.renewedFrom===contract.id)) return false;
        const endDate = startOfDay(contract.endDate);
        endDate.setHours(0, 0, 0, 0);
        const diffDays = daysBetween(today, endDate);
        return diffDays >= 0 && diffDays <= EXPIRY_THRESHOLD_DAYS;
      })
      .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());
  }, [contracts, today]);

  // 逾期未收的租金。
  // 與合約頁共用 getOverduePeriods，因此月繳 / 季繳 / 半年繳 / 年繳都會被列入，
  // 兩個頁面的判定基準一致（過去只有月繳會出現在這裡）。
  const overduePayments = useMemo(() => {
    return contracts
      .map(contract => {
        const periods = getOverduePeriods(contract, today);
        return {
          contract,
          periods,
          totalAmount: periods.reduce((sum, period) => sum + period.balance, 0),
          earliestDueDate: periods.length > 0 ? periods[0].dueDate : null,
        };
      })
      .filter(item => item.periods.length > 0)
      .sort((a, b) => {
        if (a.totalAmount !== b.totalAmount) return b.totalAmount - a.totalAmount;
        const dueDiff = (a.earliestDueDate?.getTime() || 0) - (b.earliestDueDate?.getTime() || 0);
        if (dueDiff !== 0) return dueDiff;
        return getTenantName(a.contract.tenantId).localeCompare(getTenantName(b.contract.tenantId));
      });
  }, [contracts, tenants, today]);

  const upcoming = contracts.flatMap(c=>calculateRentPeriods(c,today).filter(p=>p.balance>0 && daysBetween(today,p.dueDate)>=0 && daysBetween(today,p.dueDate)<=3));
  const deposits = contracts.filter(c=>c.endDate < day && heldDeposit(c)>0);
  const stale = repairRequests.filter(r=>r.status!==RepairRequestStatus.COMPLETED && daysBetween(startOfDay(r.requestDate),today)>=7);
  const lastExport = shared ? null : localStorage.getItem('pms.lastExport');
  const activeContractsCount = totals.leases.length;
  const futureLeases = contracts.filter(c => c.startDate > day).length;
  const missingSchedules = contracts.filter(annualIssue).length;
  const pendingRepairRequestsCount = repairRequests.filter(
    req => req.status === RepairRequestStatus.PENDING || req.status === RepairRequestStatus.IN_PROGRESS
  ).length;

  // Stat Card Component
  interface StatCardProps {
    title: string;
    value: string | number;
    icon: React.FC<React.SVGProps<SVGSVGElement>>;
    accentColor: string;
    gradientFrom: string;
    gradientTo: string;
    delay: number;
  }

  const StatCard: React.FC<StatCardProps> = ({ title, value, icon: Icon, accentColor, gradientFrom, gradientTo, delay }) => (
    <div 
      className="stat-card glass-card rounded-2xl p-6 animate-slide-up"
      style={{ '--card-accent': accentColor, animationDelay: `${delay}ms` } as React.CSSProperties}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-surface-400 mb-1">{title}</p>
          <p className="text-4xl font-bold text-white tracking-tight">{value}</p>
        </div>
        <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${gradientFrom} ${gradientTo} flex items-center justify-center shadow-lg`}>
          <Icon className="w-7 h-7 text-white" />
        </div>
      </div>
    </div>
  );
  
  // Quick Action Item Component
  interface QuickActionItemProps {
    pageId: Page;
    label: string;
    description: string;
    icon: React.FC<React.SVGProps<SVGSVGElement>>;
  }

  const QuickActionItem: React.FC<QuickActionItemProps> = ({ pageId, label, description, icon: Icon }) => {
    const targetNavItem = NAV_ITEMS.find(item => item.id === pageId);
    if (!targetNavItem || !targetNavItem.path) return null;

    return (
      <button
        onClick={() => navigate(`${targetNavItem.path}?action=add`)}
        className="w-full flex items-center gap-4 p-4 rounded-xl bg-surface-800/50 hover:bg-surface-800 border border-white/5 hover:border-primary-500/30 transition-all duration-200 group"
      >
        <div className="w-10 h-10 rounded-xl bg-primary-500/10 flex items-center justify-center group-hover:bg-primary-500/20 transition-colors">
          <Icon className="w-5 h-5 text-primary-400" />
        </div>
        <div className="flex-1 text-left">
          <p className="text-sm font-medium text-white">{label}</p>
          <p className="text-xs text-surface-500">{description}</p>
        </div>
        <ChevronRightIcon className="w-4 h-4 text-surface-500 group-hover:text-primary-400 group-hover:translate-x-1 transition-all" />
      </button>
    );
  };

  const formatDate = (date: Date): string => {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  };

  // Calculate days until expiry
  const getDaysUntilExpiry = (endDate: string) => {
    const end = startOfDay(endDate);
    end.setHours(0, 0, 0, 0);
    return daysBetween(today, end);
  };

  return (
    <div className="p-6 lg:p-8">
      {/* Welcome section */}
      <div className="mb-8 animate-slide-up">
        <h2 className="text-2xl font-bold text-white mb-2">歡迎回來 👋</h2>
        <p className="text-surface-400">
          這是您的物業管理概況
          {storageMode === 'googleSheets' && (
            <span className="ml-2 text-xs text-primary-400">• 雲端同步</span>
          )}
        </p>
      </div>

      {/* Loading indicator */}
      {isLoading && (
        <div className="mb-6 p-4 rounded-xl bg-primary-500/10 border border-primary-500/20 flex items-center gap-3">
          <svg className="animate-spin h-5 w-5 text-primary-400" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          <span className="text-sm text-primary-400">正在載入資料...</span>
        </div>
      )}

      {duplicates.size > 0 && <button className="alert-warning text-left text-warning-400 p-4 rounded-xl mb-4 w-full" onClick={() => navigate('/contracts')}>
        {duplicates.size} 筆跨合約重複收款，以下統計包含原始紀錄。前往合約核對 →
      </button>}
      {missingSchedules > 0 && <button className="text-left text-warning-400 bg-warning-500/10 p-4 rounded-xl mb-4 w-full" onClick={() => navigate('/contracts')}>
        {missingSchedules} 份年繳合約排程待核對，應收及欠款可能不完整。前往合約檢查 →
      </button>}
      <div className="flex gap-3 flex-wrap mb-5 text-sm">
        <button className="rounded-xl px-4 py-3 bg-primary-500/15 text-primary-400" onClick={()=>navigate('/collections')}>每月收租 · 3 天內到期 {upcoming.length} 期 →</button>
        {deposits.map(c=><button key={c.id} className="text-warning-400" onClick={()=>navigate('/contracts?view='+encodeURIComponent(c.id))}>{c.contractInternalId} 退租押金待處理 ${heldDeposit(c).toLocaleString()} →</button>)}
        {!!stale.length && <button className="text-warning-400" onClick={()=>navigate('/repair-requests')}>{stale.length} 筆報修超過 7 天 →</button>}
        {!shared && (!lastExport || daysBetween(startOfDay(lastExport),today)>=30) && <p className="text-surface-400 my-auto">近 30 天未記錄匯出，請至系統設定備份。</p>}
      </div>
      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6 mb-8">
        <StatCard 
          title="有效合約總數" 
          value={activeContractsCount} 
          icon={DocumentTextIcon} 
          accentColor="#10b981"
          gradientFrom="from-primary-500"
          gradientTo="to-primary-700"
          delay={0}
        />
        <StatCard 
          title="管理中物件" 
          value={properties.length} 
          icon={BuildingOfficeIcon} 
          accentColor="#3b82f6"
          gradientFrom="from-blue-500"
          gradientTo="to-blue-700"
          delay={100}
        />
        <StatCard 
          title="登記承租人" 
          value={tenants.length} 
          icon={UsersIcon} 
          accentColor="#f59e0b"
          gradientFrom="from-accent-500"
          gradientTo="to-accent-700"
          delay={200}
        />
        <StatCard 
          title="待處理維修" 
          value={pendingRepairRequestsCount} 
          icon={WrenchScrewdriverIcon} 
          accentColor="#ef4444"
          gradientFrom="from-red-500"
          gradientTo="to-red-700"
          delay={300}
        />
      </div>

      <section className="glass-card p-5 rounded-2xl mb-6">
        <div className="flex flex-wrap gap-2 justify-between mb-4">
          <h3 className="text-white font-semibold">{today.getMonth() + 1} 月租金</h3>
          <span className="text-sm text-surface-300">待入住 {futureLeases} 份合約 · 目前空置 {totals.vacant} 間 · 出租率 {totals.rentable ? Math.round(100 * (1 - totals.vacant / totals.rentable)) + '%' : '—'}</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Object.entries({'本月應收': totals.due, '本月實收': totals.received - totals.offsets, '本月各期餘額': totals.outstanding, '累計到期未收': totals.arrears}).map(([label, value]) =>
            <div key={label}><p className="text-xs text-surface-400">{label}</p>
              <strong className={label === '累計到期未收' && value ? 'text-danger-400 text-xl' : 'text-white text-xl'}>${value.toLocaleString()}</strong>
            </div>)}
        </div>
        <p className="text-primary-400 mt-4">本月收繳率 · {totals.due ? ((1-totals.outstanding/totals.due)*100).toFixed(1)+'%' : '無應收'}（按本月應收期別）</p>
        <p className="text-xs text-surface-400 mt-2">實收按收款日期統計，含補繳與預繳。另有押金抵租 ${totals.offsets.toLocaleString()}，計入收繳率。各期餘額依應收日統計，含本月尚未到期的租金。</p>
      </section>
      <TaskCenter today={today} />
      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Expiring Contracts Card */}
        <div className="lg:col-span-2 glass-card rounded-2xl overflow-hidden animate-slide-up" style={{ animationDelay: '200ms' }}>
          <div className="flex items-center justify-between p-6 border-b border-white/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-warning-500/10 flex items-center justify-center">
                <CalendarDaysIcon className="w-5 h-5 text-warning-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">租約即將到期</h2>
                <p className="text-xs text-surface-500">未來 {EXPIRY_THRESHOLD_DAYS} 天</p>
              </div>
            </div>
            {expiringContracts.length > 0 && (
              <span className="badge badge-warning">{expiringContracts.length} 筆</span>
            )}
          </div>
          
          <div className="p-4">
            {expiringContracts.length > 0 ? (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-2">
                {expiringContracts.map((contract, index) => {
                  const daysLeft = getDaysUntilExpiry(contract.endDate);
                  return (
                    <div 
                      key={contract.id} 
                      className="alert-warning p-4 rounded-xl transition-all hover:translate-x-1"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <p className="text-sm font-medium text-white mb-1">
                            {contract.contractInternalId}
                          </p>
                          <p className="text-xs text-surface-400 mb-0.5">
                            <span className="text-surface-500">物件：</span>{getPropertyAddress(contract.propertyId)}
                          </p>
                          <p className="text-xs text-surface-400">
                            <span className="text-surface-500">承租人：</span>{getTenantName(contract.tenantId)}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className={`text-2xl font-bold ${daysLeft <= 14 ? 'text-danger-400' : 'text-warning-400'}`}>
                            {daysLeft}
                          </span>
                          <p className="text-xs text-surface-500">天後到期</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state py-8">
                <CalendarDaysIcon className="empty-state-icon w-16 h-16" />
                <p className="text-surface-400">目前沒有即將到期的合約</p>
              </div>
            )}
          </div>
        </div>
        
        {/* Quick Actions Card */}
        <div className="glass-card rounded-2xl overflow-hidden animate-slide-up" style={{ animationDelay: '300ms' }}>
          <div className="p-6 border-b border-white/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary-500/10 flex items-center justify-center">
                <PlusIcon className="w-5 h-5 text-primary-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">快速操作</h2>
                <p className="text-xs text-surface-500">常用功能捷徑</p>
              </div>
            </div>
          </div>
          
          <div className="p-4 space-y-2">
            <QuickActionItem pageId={Page.TENANTS} label="新增承租人" description="登記新的租客資料" icon={UsersIcon} />
            <QuickActionItem pageId={Page.PROPERTIES} label="新增物件" description="登記管理新物業" icon={BuildingOfficeIcon} />
            <QuickActionItem pageId={Page.CONTRACTS} label="新增合約" description="建立租賃合約" icon={DocumentTextIcon} />
            <QuickActionItem pageId={Page.REPAIR_REQUESTS} label="新增報修" description="登記維修請求" icon={WrenchScrewdriverIcon} />
          </div>
          
          {/* System Status */}
          <div className="p-4 border-t border-white/5 mt-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="w-2 h-2 rounded-full bg-primary-500 animate-pulse"></span>
              <span className="text-surface-400">系統狀態：</span>
              <span className="text-primary-400">{error ? '請檢查設定' : pendingSyncKeys.length ? '尚未同步' : storageMode === 'googleSheets' ? '已同步' : '本機儲存'}</span>
            </div>
          </div>
        </div>

        {/* Overdue Payments Card */}
        <div className="lg:col-span-2 glass-card rounded-2xl overflow-hidden animate-slide-up" style={{ animationDelay: '400ms' }}>
          <div className="flex items-center justify-between p-6 border-b border-white/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-danger-500/10 flex items-center justify-center">
                <ExclamationTriangleIcon className="w-5 h-5 text-danger-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">欠租排行 · 依合約</h2>
                <p className="text-xs text-surface-500">截至今天尚未收齊，含已到期合約</p>
              </div>
            </div>
            {overduePayments.length > 0 && (
              <span className="badge badge-danger">{overduePayments.length} 筆</span>
            )}
          </div>
          
          <div className="p-4">
            {overduePayments.length > 0 ? (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-2">
                {overduePayments.map(({ contract, periods, totalAmount, earliestDueDate }, index) => (
                  <div
                    key={contract.id}
                    className="alert-danger p-4 rounded-xl transition-all hover:translate-x-1"
                    style={{ animationDelay: `${index * 50}ms` }}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-white mb-1">
                          {contract.contractInternalId}
                          <span className="ml-2 text-xs font-normal text-surface-400">{contract.paymentCycle}{contract.endDate < day ? ' · 已到期' : ''}</span>
                        </p>
                        <p className="text-xs text-surface-400 mb-0.5">
                          <span className="text-surface-500">物件：</span>{getPropertyAddress(contract.propertyId)}
                        </p>
                        <p className="text-xs text-surface-400 mb-0.5">
                          <span className="text-surface-500">承租人：</span>{getTenantName(contract.tenantId)}
                        </p>
                        {earliestDueDate && (
                          <p className="text-xs text-danger-400">
                            <span className="text-surface-500">最早應收日：</span>
                            {formatDate(earliestDueDate)} · {daysBetween(earliestDueDate,today) ? '逾期 '+daysBetween(earliestDueDate,today)+' 天' : '今日到期'}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="text-xl font-bold text-danger-400">
                          ${totalAmount.toLocaleString()}
                        </span>
                        <p className="text-xs text-surface-500">
                          {periods.length > 1 ? `${periods.length} 期未收` : '1 期未收'}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state py-8">
                <div className="w-16 h-16 rounded-full bg-primary-500/10 flex items-center justify-center mx-auto mb-4">
                  <svg className="w-8 h-8 text-primary-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                  </svg>
                </div>
                <p className="text-surface-400">已排程的租金目前沒有到期未收款項</p>
              </div>
            )}
          </div>
        </div>

        <section className="glass-card rounded-2xl p-6 space-y-4">
          <h3 className="text-lg font-semibold text-white">{today.getFullYear()} 年收支</h3>
          {Object.entries({'租金入帳': totals.income, '維修支出': totals.repairs, '其他支出': totals.other, '購入設備': totals.purchases, '收支差額': totals.net}).map(([label, value]) =>
            <div key={label} className="flex justify-between gap-2 text-sm text-surface-300"><span>{label}</span><strong>${value.toLocaleString()}</strong></div>)}
          <p className="text-xs text-surface-400">統計至今天，含押金抵租及已登錄支出。維修以付款日為準，舊紀錄沿用完成日。</p>
          <h4 className="text-primary-400 font-medium border-t border-white/10 pt-4">30 天內保固到期 · {totals.expiring.length} 件</h4>
          {totals.expiring.map(asset => <button className="block text-sm text-left" key={asset.id}
            onClick={() => navigate('/property-assets?property=' + encodeURIComponent(asset.propertyId))}>
            {asset.nameBrandModel} · {getPropertyAddress(asset.propertyId)} →
          </button>)}
        </section>
      </div>
    </div>
  );
};

export default HomePage;
