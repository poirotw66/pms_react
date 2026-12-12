import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { Modal } from './common/Modal.tsx';
import { searchRecords } from '../lib/search.ts';

export function Search() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { data } = useData();
  const results = searchRecords(data, query);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  return (
    <>
      <button
        type="button"
        className="icon-btn icon-btn-primary"
        title="全站搜尋"
        aria-label="全站搜尋"
        onClick={() => setOpen(true)}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="M15 15l6 6" />
        </svg>
      </button>
      <Modal title="全站搜尋" isOpen={open} onClose={close} size="lg">
        <input
          className="w-full bg-surface-800 rounded-xl p-3"
          type="search"
          autoFocus
          autoComplete="off"
          aria-label="搜尋房客、電話、地址或合約"
          placeholder="房客、電話、地址或合約編號"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="max-h-[50vh] overflow-y-auto mt-3">
          {query.trim() && !results.length && <p role="status">找不到符合的資料</p>}
          {results.map((r) => (
            <Link
              key={r.path}
              className="block py-3 border-b border-white/10 hover:text-primary-400 break-words"
              to={r.path}
              onClick={close}
            >
              <span className="text-xs text-primary-400">{r.kind}</span>
              <br />
              {r.label}
            </Link>
          ))}
        </div>
      </Modal>
    </>
  );
}
