import { Search } from './components/Search.tsx';
import { SharedActivity } from './components/SharedActivity.tsx';
import { lockPage } from './components/VaultGate.tsx';
import { unlocked } from './services/vault.ts';
import React, { useState } from 'react';
import { Routes, Route, Link, useLocation, Outlet } from 'react-router-dom';
import { Page, NAV_ITEMS, BellAlertIcon } from './constants.tsx';
import { useData } from './contexts/DataContext.tsx';
import { TaskCenter } from './components/TaskCenter.tsx';
import HomePage from './components/HomePage.tsx';
import Collections from './components/Collections.tsx';
import { Modal } from './components/common/Modal.tsx';
import SettingsModal from './components/SettingsModal.tsx';

const Finance = React.lazy(() => import('./components/Finance.tsx'));
const TenantManagement = React.lazy(() => import('./components/TenantManagement.tsx'));
const PropertyManagement = React.lazy(() => import('./components/PropertyManagement.tsx'));
const ContractManagement = React.lazy(() => import('./components/ContractManagement.tsx'));
const RepairRequestManagement = React.lazy(() => import('./components/RepairRequestManagement.tsx'));
const PropertyAssetManagement = React.lazy(() => import('./components/PropertyAssetManagement.tsx'));
const PotentialTenantManagement = React.lazy(() => import('./components/PotentialTenantManagement.tsx'));

// Menu icon component
const MenuIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
  </svg>
);

const CloseIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const SettingsIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
  </svg>
);

const RefreshIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
    />
  </svg>
);

const CloudIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.25 15a4.5 4.5 0 0 0 4.5 4.5H18a3.75 3.75 0 0 0 1.332-7.257 3 3 0 0 0-3.758-3.848 5.25 5.25 0 0 0-10.233 2.33A4.502 4.502 0 0 0 2.25 15Z"
    />
  </svg>
);

const StorageIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth={1.5}
    stroke="currentColor"
    {...props}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125"
    />
  </svg>
);

const sections = [
  { label: '總覽', paths: ['/', '/tasks'] },
  { label: '租務管理', paths: ['/collections', '/contracts', '/tenants', '/potential-tenants'] },
  { label: '房產管理', paths: ['/properties', '/property-assets', '/repair-requests'] },
  { label: '財務分析', paths: ['/finance'] },
];
const links = [...NAV_ITEMS, { id: 'tasks', path: '/tasks', label: '待辦中心', icon: BellAlertIcon }];
const mobile = { '/': '首頁', '/collections': '收租', '/properties': '物件', '/finance': '財務' };

const App: React.FC = () => {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const menuClose = React.useRef<HTMLButtonElement>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const workspace = useData();
  const { storageMode, isLoading, error, refreshData, pendingSyncKeys, preview, shared } = workspace;

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    setIsMobileMenuOpen(false);
  }, [location.pathname]);
  React.useEffect(() => {
    if (!isMobileMenuOpen) return;
    const origin = document.activeElement;
    menuClose.current?.focus();
    const desktop = window.matchMedia('(min-width:1024px)');
    const resize = () => {
      if (desktop.matches) setIsMobileMenuOpen(false);
    };
    desktop.addEventListener('change', resize);
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('keydown', close);
      desktop.removeEventListener('change', resize);
      if (origin instanceof HTMLElement && !document.querySelector('dialog[open]'))
        origin.focus({ preventScroll: true });
    };
  }, [isMobileMenuOpen]);

  const currentPageMeta =
    links.find((item) => {
      if (item.path === '/') return location.pathname === '/';
      return location.pathname.startsWith(item.path);
    }) || NAV_ITEMS.find((item) => item.id === Page.HOME)!;

  const handleRefresh = async () => {
    try {
      await refreshData();
      if (!shared && (storageMode === 'googleSheets' || preview)) setIsSettingsOpen(true);
    } catch (err) {
      console.error('Refresh failed', err);
    }
  };

  return (
    <div className="flex min-h-screen bg-surface-950">
      {/* Mobile menu overlay */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`pms-sidebar fixed inset-y-0 z-50 w-60 flex flex-col lg:translate-x-0 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'}`}
      >
        <div className="relative px-5 py-5 flex items-center gap-3">
          <svg className="size-9" viewBox="0 0 36 36" aria-hidden="true">
            <rect width="36" height="36" rx="10" fill="#6cdeba" />
            <path d="M7 17 18 8l11 9v11h-8v-8h-6v8H7z" fill="#13382f" />
          </svg>
          <strong className="text-lg">物業管理</strong>
          {/* Mobile close button */}
          <button
            ref={menuClose}
            aria-label="關閉選單"
            className="absolute top-6 right-4 p-2 text-surface-400 hover:text-white lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 min-h-0 px-4 py-4 overflow-y-auto">
          {sections.map((group) => (
            <div key={group.label} className="mb-4">
              <h2 className="text-xs text-surface-400 px-3 mb-1">{group.label}</h2>
              {group.paths.map((path) => {
                const item = links.find((link) => link.path === path)!;
                return (
                  <Link
                    key={path}
                    to={path}
                    onClick={() => setIsMobileMenuOpen(false)}
                    aria-current={location.pathname === path ? 'page' : undefined}
                  >
                    <item.icon className="size-5" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar footer */}
        <div className="px-6 py-4 border-t border-white/5">
          <h2 className="text-xs text-surface-400 mb-2">系統管理</h2>
          <button
            onClick={() => {
              setIsMobileMenuOpen(false);
              setIsSettingsOpen(true);
            }}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-surface-800/50 hover:bg-surface-800 border border-white/5 transition-colors cursor-pointer"
          >
            {storageMode === 'googleSheets' ? (
              <CloudIcon className="w-5 h-5 text-primary-400" />
            ) : (
              <StorageIcon className="w-5 h-5 text-surface-400" />
            )}
            <div className="flex-1 min-w-0 text-left">
              <p className="text-xs font-medium text-white">
                {shared ? '共用物業系統' : storageMode === 'googleSheets' ? 'Google Sheets' : '本機儲存'}
              </p>
              <p className="text-xs text-surface-500">{shared ? '操作紀錄與回收桶' : '設定與備份'}</p>
            </div>
            <SettingsIcon className="w-4 h-4 text-surface-500" />
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <div inert={isMobileMenuOpen} className="flex-1 min-w-0 flex flex-col lg:ml-60">
        {/* Top header */}
        <header className="sticky top-0 z-30 pms-bar">
          <div className="flex items-center justify-between px-3 sm:px-6 py-2 sm:py-3">
            {/* Mobile menu button */}
            <button
              className="p-2 -ml-2 text-surface-400 hover:text-white lg:hidden"
              aria-expanded={isMobileMenuOpen}
              aria-label="開啟選單"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <MenuIcon className="w-6 h-6" />
            </button>

            <h1 className="text-sm sm:text-lg font-semibold text-white flex-1 ml-2 lg:ml-0">
              {currentPageMeta.label}
            </h1>

            {/* Header actions */}
            <div className="flex items-center gap-0 sm:gap-3">
              {shared && !pendingSyncKeys.length && !error && !isLoading && !workspace.remoteUpdate && (
                <span role="status" className="sync-state">
                  已同步
                </span>
              )}
              {/* Loading indicator */}
              {isLoading && (
                <div className="hidden sm:flex items-center gap-2 text-xs text-surface-400">
                  <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    ></path>
                  </svg>
                  <span className="hidden sm:inline">同步中...</span>
                </div>
              )}

              {unlocked() && (
                <button className="text-primary-400 text-sm" onClick={lockPage}>
                  鎖定
                </button>
              )}
              <Search />
              {/* Refresh button */}
              <button
                onClick={handleRefresh}
                className="icon-btn icon-btn-primary"
                title="重新載入資料"
                disabled={isLoading}
              >
                <RefreshIcon className={`w-5 h-5 text-surface-400 ${isLoading ? 'animate-spin' : ''}`} />
              </button>

              {/* Settings button */}
              <button
                onClick={() => setIsSettingsOpen(true)}
                className="icon-btn icon-btn-primary"
                title="系統設定"
              >
                <SettingsIcon className="w-5 h-5 text-surface-400" />
              </button>
            </div>
          </div>

          {workspace.shared && (workspace.remoteUpdate || pendingSyncKeys.length > 0) && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 px-6 py-2 border-t border-white/10 text-sm"
            >
              {pendingSyncKeys.length ? (
                <>
                  <span className="text-warning-400">
                    {error ? '尚未同步，請勿關閉分頁。' : '自動儲存中…'}
                  </span>
                  <button
                    className="shrink-0 rounded-lg bg-primary-600 px-3 py-2 text-white"
                    disabled={isLoading}
                    onClick={workspace.retrySync}
                  >
                    {isLoading ? '儲存中…' : error ? '重試同步' : '立即儲存'}
                  </button>
                </>
              ) : (
                <button className="text-warning-400" onClick={handleRefresh}>
                  雲端有更新 · 儲存手邊的表單後按此重新載入
                </button>
              )}
            </div>
          )}
          {!shared && (pendingSyncKeys.length > 0 || preview) && (
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="px-6 py-2 text-sm text-warning-400 text-left"
            >
              {preview ? '本機與雲端不同，請比對資料' : '尚有本機變更未同步'} · 開啟設定
            </button>
          )}
          {/* Error banner */}
          {error && (
            <div className="px-6 py-2 bg-danger-500/10 border-t border-danger-500/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-danger-400">⚠️ {error}</p>
              </div>
            </div>
          )}
        </header>

        {/* Main content */}
        <main inert={shared && isLoading} className="flex-grow w-full max-w-[1480px] mx-auto">
          <React.Suspense fallback={<p className="p-6 text-surface-400">載入中…</p>}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route
                path="/tasks"
                element={
                  <div className="p-4 lg:p-8">
                    <TaskCenter />
                  </div>
                }
              />
              <Route path="/collections" element={<Collections />} />
              <Route path="/finance" element={<Finance />} />
              <Route path="/tenants" element={<TenantManagement />} />
              <Route path="/properties" element={<PropertyManagement />} />
              <Route path="/contracts" element={<ContractManagement />} />
              <Route path="/repair-requests" element={<RepairRequestManagement />} />
              <Route path="/property-assets" element={<PropertyAssetManagement />} />
              <Route path="/potential-tenants" element={<PotentialTenantManagement />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </React.Suspense>
          <Outlet />
        </main>

        <nav aria-label="手機快捷導覽" className="mobile-tabs lg:hidden">
          {Object.entries(mobile).map(([path, label]) => {
            const Icon = links.find((link) => link.path === path)!.icon;
            return (
              <Link key={path} to={path} aria-current={location.pathname === path ? 'page' : undefined}>
                <Icon className="size-5" />
                {label}
              </Link>
            );
          })}
          <button
            aria-expanded={isMobileMenuOpen}
            aria-current={!(location.pathname in mobile) ? 'page' : undefined}
            onClick={() => setIsMobileMenuOpen(true)}
          >
            <MenuIcon className="size-5" />
            更多
          </button>
        </nav>
        {/* Footer */}
        <footer className="border-t border-white/5 px-6 py-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-surface-500">
            <p>© {new Date().getFullYear()} 綜合物業管理系統</p>
            <p className="flex items-center gap-1">
              <span
                className={`w-2 h-2 rounded-full ${storageMode === 'googleSheets' ? 'bg-primary-500' : 'bg-surface-500'} animate-pulse`}
              ></span>
              {storageMode === 'googleSheets' ? 'Google Sheets 雲端儲存' : '本機瀏覽器儲存'}
            </p>
          </div>
        </footer>
      </div>

      {/* Settings Modal */}
      {workspace.shared ? (
        <Modal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          title="共用物業系統"
          size="lg"
        >
          <SharedActivity workspace={workspace} />
        </Modal>
      ) : (
        <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
      )}
    </div>
  );
};

export default App;
