import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import {
  Search, Plus, Upload, Trash2, ChevronUp, ChevronDown,
  ChevronsUpDown, RefreshCw, Camera, X, Check, AlertCircle,
  TrendingDown, TrendingUp, Minus, Edit2, Download, Zap, Clock
} from 'lucide-react';
import AddItemModal from './AddItemModal.jsx';

// ── Constants ─────────────────────────────────────────────────────────────────
const STORES = [
  { key: 'superliquor',   label: 'SuperLiquor',   url: 'superliquor.co.nz' },
  { key: 'liquorland',    label: 'Liquorland',     url: 'liquorland.co.nz' },
  { key: 'thirstyliquor', label: 'Thirsty Liquor', url: 'thirstyliquor.co.nz' },
  { key: 'bottleo',       label: 'The Bottle-O',   url: 'thebottleo.co.nz' },
];

const API       = '/api/products';
const SCRAPE_API = '/api/scrape';

// ── Utility helpers ───────────────────────────────────────────────────────────
const fmt = (v) => (v == null ? '–' : `$${Number(v).toFixed(2)}`);

function pctDiff(competitor, gimme) {
  if (competitor == null || gimme == null || gimme === 0) return null;
  return ((competitor - gimme) / gimme) * 100;
}

function weeklyChange(current, last) {
  if (current == null || last == null || last === 0) return null;
  return ((current - last) / last) * 100;
}

function timeAgo(isoStr) {
  if (!isoStr) return null;
  const diff = Date.now() - new Date(isoStr + (isoStr.endsWith('Z') ? '' : 'Z')).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function CompBadge({ competitor, gimme }) {
  const diff = pctDiff(competitor, gimme);
  if (diff === null) return null;
  const abs = Math.abs(diff).toFixed(1);
  if (Math.abs(diff) < 0.05) return <span className="badge-same">=0%</span>;
  if (diff > 0) return <span className="badge-cheaper">+{abs}%</span>;
  return <span className="badge-expensive">-{abs}%</span>;
}

function WeeklyChange({ current, last }) {
  const pct = weeklyChange(current, last);
  if (pct === null) return <span className="change-neutral text-xs">–</span>;
  if (Math.abs(pct) < 0.05)
    return <span className="change-neutral flex items-center gap-0.5"><Minus size={10} />0%</span>;
  if (pct < 0)
    return <span className="change-down flex items-center gap-0.5"><TrendingDown size={11} />{Math.abs(pct).toFixed(1)}%</span>;
  return <span className="change-up flex items-center gap-0.5"><TrendingUp size={11} />+{pct.toFixed(1)}%</span>;
}

function SortIcon({ col, sortBy, sortDir }) {
  if (sortBy !== col) return <ChevronsUpDown size={13} className="ml-1 text-gray-300" />;
  return sortDir === 'asc'
    ? <ChevronUp size={13} className="ml-1 text-orange-500" />
    : <ChevronDown size={13} className="ml-1 text-orange-500" />;
}

// ── Scrape Progress Bar ───────────────────────────────────────────────────────
function ScrapeProgress({ job, onDone }) {
  if (!job || job.status === 'idle') return null;

  const pct = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;
  const isDone = job.status === 'done';

  return (
    <div className={`mx-4 sm:mx-6 mb-3 rounded-xl border px-4 py-3 text-sm
                     ${isDone
                       ? 'bg-green-50 border-green-200'
                       : 'bg-blue-50 border-blue-200'}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 font-medium text-gray-700">
          {isDone
            ? <Check size={15} className="text-green-600" />
            : <RefreshCw size={15} className="animate-spin text-blue-600" />}
          {isDone
            ? `Scrape complete — ${job.done} products updated${job.errors > 0 ? `, ${job.errors} errors` : ''}`
            : `Scraping prices… ${job.done} / ${job.total}`}
        </div>
        {isDone && (
          <button onClick={onDone} className="text-gray-400 hover:text-gray-600">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="w-full bg-gray-200 rounded-full h-1.5">
        <div
          className={`h-1.5 rounded-full transition-all duration-300
                      ${isDone ? 'bg-green-500' : 'bg-blue-500'}`}
          style={{ width: `${isDone ? 100 : pct}%` }}
        />
      </div>
      {job.lastProduct && !isDone && (
        <div className="mt-1 text-xs text-gray-400 truncate">↳ {job.lastProduct}</div>
      )}
    </div>
  );
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ message, type, onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [onClose]);
  const colors = { success: 'bg-green-600', error: 'bg-red-600', info: 'bg-blue-600' };
  return (
    <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3
                     rounded-lg text-white shadow-xl text-sm ${colors[type] || colors.info}`}>
      {type === 'error' ? <AlertCircle size={16} /> : <Check size={16} />}
      <span>{message}</span>
      <button onClick={onClose} className="ml-2 opacity-70 hover:opacity-100"><X size={14} /></button>
    </div>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [products, setProducts]         = useState([]);
  const [loading, setLoading]           = useState(true);
  const [search, setSearch]             = useState('');
  const [sortBy, setSortBy]             = useState('name');
  const [sortDir, setSortDir]           = useState('asc');
  const [selected, setSelected]         = useState(new Set());
  const [showModal, setShowModal]       = useState(false);
  const [editProduct, setEditProduct]   = useState(null);
  const [toast, setToast]               = useState(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);

  // ── Scrape state ────────────────────────────────────────────────────────────
  const [scrapeJob, setScrapeJob]       = useState(null); // { status, done, total, errors, lastProduct }
  const scrapeEventSource               = useRef(null);

  const fileInputRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => setToast({ message, type }), []);

  // ── Last scraped timestamp (max across all products) ────────────────────────
  const lastScrapedAt = products.reduce((best, p) => {
    if (!p.last_scraped_at) return best;
    return !best || p.last_scraped_at > best ? p.last_scraped_at : best;
  }, null);

  // ── Data fetching ────────────────────────────────────────────────────────────
  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await axios.get(API);
      setProducts(data);
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to load products', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  // ── SSE: connect to scrape stream ───────────────────────────────────────────
  const connectScrapeStream = useCallback(() => {
    if (scrapeEventSource.current) {
      scrapeEventSource.current.close();
    }
    const es = new EventSource(`${SCRAPE_API}/stream`);
    scrapeEventSource.current = es;

    es.addEventListener('start', (e) => {
      const d = JSON.parse(e.data);
      setScrapeJob({ status: 'running', done: 0, total: d.total, errors: 0, lastProduct: null });
    });

    es.addEventListener('progress', (e) => {
      const d = JSON.parse(e.data);
      setScrapeJob(prev => ({
        ...prev,
        done:        d.done,
        total:       d.total,
        errors:      d.error ? (prev?.errors ?? 0) + 1 : (prev?.errors ?? 0),
        lastProduct: d.productName,
      }));
    });

    es.addEventListener('done', (e) => {
      const d = JSON.parse(e.data);
      setScrapeJob({ status: 'done', done: d.done, total: d.total, errors: d.errors });
      fetchProducts(); // refresh prices
    });

    es.addEventListener('status', (e) => {
      const d = JSON.parse(e.data);
      if (d.status === 'running') {
        setScrapeJob({ status: 'running', done: d.done, total: d.total, errors: d.errors, lastProduct: null });
      }
    });

    es.onerror = () => {
      // SSE disconnected — that's fine when server restarts or stream ends
    };
  }, [fetchProducts]);

  useEffect(() => {
    connectScrapeStream();
    return () => scrapeEventSource.current?.close();
  }, [connectScrapeStream]);

  // ── Trigger scrape ───────────────────────────────────────────────────────────
  const triggerScrape = async () => {
    if (scrapeJob?.status === 'running') return;
    if (products.length === 0) {
      showToast('Add some products first', 'info');
      return;
    }
    try {
      setScrapeJob({ status: 'running', done: 0, total: products.length, errors: 0 });
      await axios.post(SCRAPE_API);
    } catch (err) {
      if (err.response?.status === 409) {
        showToast('A scrape is already running', 'info');
      } else {
        showToast(err.response?.data?.error || 'Scrape failed to start', 'error');
        setScrapeJob(null);
      }
    }
  };

  // ── Sorting ──────────────────────────────────────────────────────────────────
  const handleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(col); setSortDir('asc'); }
  };

  const sorted = [...products]
    .filter(p => p.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      let av = a[sortBy], bv = b[sortBy];
      if (av == null) av = sortDir === 'asc' ? Infinity : -Infinity;
      if (bv == null) bv = sortDir === 'asc' ? Infinity : -Infinity;
      if (typeof av === 'string') av = av.toLowerCase();
      if (typeof bv === 'string') bv = bv.toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

  // ── Summary ──────────────────────────────────────────────────────────────────
  const gimmeCount = products.filter(p => {
    if (p.gimme_price == null) return false;
    const comps = STORES.map(s => p[`${s.key}_price`]).filter(v => v != null);
    return comps.length > 0 && comps.every(c => p.gimme_price <= c);
  }).length;

  const compareableCount = products.filter(p =>
    p.gimme_price != null && STORES.some(s => p[`${s.key}_price`] != null)
  ).length;

  // ── Selection ────────────────────────────────────────────────────────────────
  const toggleAll = () =>
    setSelected(selected.size === sorted.length ? new Set() : new Set(sorted.map(p => p.id)));

  const toggleOne = (id) =>
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // ── Delete ───────────────────────────────────────────────────────────────────
  const deleteOne = async (id) => {
    if (!window.confirm('Delete this product?')) return;
    try {
      await axios.delete(`${API}/${id}`);
      setProducts(prev => prev.filter(p => p.id !== id));
      setSelected(prev => { const n = new Set(prev); n.delete(id); return n; });
      showToast('Product deleted');
    } catch (err) { showToast(err.response?.data?.error || 'Delete failed', 'error'); }
  };

  const deleteBulk = async () => {
    if (selected.size === 0 || !window.confirm(`Delete ${selected.size} product(s)?`)) return;
    try {
      await axios.delete(`${API}/bulk`, { data: { ids: [...selected] } });
      setProducts(prev => prev.filter(p => !selected.has(p.id)));
      setSelected(new Set());
      showToast(`${selected.size} product(s) deleted`);
    } catch (err) { showToast(err.response?.data?.error || 'Bulk delete failed', 'error'); }
  };

  // ── CSV ──────────────────────────────────────────────────────────────────────
  const handleCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await axios.post(`${API}/bulk`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
      showToast(`CSV imported: ${data.processed} rows processed`);
      fetchProducts();
    } catch (err) { showToast(err.response?.data?.error || 'CSV upload failed', 'error'); }
    finally { e.target.value = ''; }
  };

  // ── Snapshot ─────────────────────────────────────────────────────────────────
  const triggerSnapshot = async () => {
    setSnapshotLoading(true);
    try {
      const { data } = await axios.post(`${API}/snapshot`);
      showToast(`Snapshot saved for week ${data.week} (${data.snapshots_saved} products)`);
      fetchProducts();
    } catch (err) { showToast(err.response?.data?.error || 'Snapshot failed', 'error'); }
    finally { setSnapshotLoading(false); }
  };

  // ── CSV Template download ─────────────────────────────────────────────────
  const downloadTemplate = () => {
    const header = 'product_name,superliquor_price,liquorland_price,thirstyliquor_price,bottleo_price,gimme_price\n';
    const example = 'Johnnie Walker Black Label 1L,79.99,82.00,78.50,81.00,75.00\n';
    const blob = new Blob([header + example], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: 'gimme_price_template.csv'
    });
    a.click(); URL.revokeObjectURL(a.href);
  };

  // ── Save from modal ──────────────────────────────────────────────────────────
  const handleSave = async (formData) => {
    try {
      if (editProduct) {
        const { data } = await axios.put(`${API}/${editProduct.id}`, formData);
        setProducts(prev => prev.map(p => p.id === data.id ? { ...p, ...data } : p));
        showToast('Product updated');
      } else {
        const { data } = await axios.post(API, formData);
        setProducts(prev => [...prev, { ...data, last_gimme_price: null }]);
        showToast('Product added');
      }
      setShowModal(false);
      setEditProduct(null);
    } catch (err) { throw new Error(err.response?.data?.error || 'Save failed'); }
  };

  // ── Column header ─────────────────────────────────────────────────────────────
  const Th = ({ col, children, className = '' }) => (
    <th onClick={() => handleSort(col)} className={className}>
      <div className="flex items-center gap-0.5">
        {children}
        <SortIcon col={col} sortBy={sortBy} sortDir={sortDir} />
      </div>
    </th>
  );

  // ── Store price cell ──────────────────────────────────────────────────────────
  const StorePriceCell = ({ product, storeKey }) => {
    const current = product[`${storeKey}_price`];
    const last    = product[`last_${storeKey}_price`];
    const gimme   = product.gimme_price;
    return (
      <td className="px-3 py-2.5 align-top">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-medium text-gray-800">{fmt(current)}</span>
          <CompBadge competitor={current} gimme={gimme} />
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-gray-400 text-xs">
          <span>{fmt(last)}</span>
          <span>→</span>
          <WeeklyChange current={current} last={last} />
        </div>
      </td>
    );
  };

  // ── GIMME price cell ──────────────────────────────────────────────────────────
  const GimmePriceCell = ({ product }) => (
    <td className="gimme-col-cell px-3 py-2.5 align-top">
      <div className="font-bold text-orange-700 text-base">{fmt(product.gimme_price)}</div>
      <div className="mt-0.5 flex items-center gap-1 text-orange-400 text-xs">
        <span>{fmt(product.last_gimme_price)}</span>
        <span>→</span>
        <WeeklyChange current={product.gimme_price} last={product.last_gimme_price} />
      </div>
    </td>
  );

  const scrapeRunning = scrapeJob?.status === 'running';

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50">
      {/* ── Header ── */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-full px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
          {/* Logo */}
          <div className="flex items-center gap-2 mr-2">
            <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center">
              <span className="text-white font-black text-sm">G</span>
            </div>
            <div>
              <div className="font-bold text-gray-900 leading-tight">GIMME</div>
              <div className="text-xs text-gray-400 leading-tight">Price Tracker</div>
            </div>
          </div>

          {/* Search */}
          <div className="flex-1 min-w-[200px] relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search products…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm
                         focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent
                         bg-gray-50 placeholder-gray-400"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* ★ Refresh Prices button */}
            <button
              onClick={triggerScrape}
              disabled={scrapeRunning}
              title="Scrape live prices from all 4 competitor sites"
              className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg
                          transition-colors border
                          ${scrapeRunning
                            ? 'bg-blue-50 border-blue-200 text-blue-600 cursor-not-allowed'
                            : 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'}`}
            >
              {scrapeRunning
                ? <><RefreshCw size={15} className="animate-spin" /> Scraping…</>
                : <><Zap size={15} /> Refresh Prices</>}
            </button>

            <button
              onClick={() => { setEditProduct(null); setShowModal(true); }}
              className="flex items-center gap-1.5 px-3 py-2 bg-orange-500 hover:bg-orange-600
                         text-white text-sm font-medium rounded-lg transition-colors"
            >
              <Plus size={15} /> Add Item
            </button>

            <label className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200
                              hover:bg-gray-50 text-gray-700 text-sm font-medium rounded-lg
                              transition-colors cursor-pointer">
              <Upload size={15} /> Import CSV
              <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleCSV} />
            </label>

            <button onClick={downloadTemplate}
              className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200
                         hover:bg-gray-50 text-gray-700 text-sm rounded-lg transition-colors"
              title="Download CSV template">
              <Download size={15} /> Template
            </button>

            <button onClick={triggerSnapshot} disabled={snapshotLoading}
              className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200
                         hover:bg-gray-50 text-gray-600 text-sm rounded-lg transition-colors disabled:opacity-50"
              title="Save current prices as weekly snapshot">
              {snapshotLoading ? <RefreshCw size={15} className="animate-spin" /> : <Camera size={15} />}
              Snapshot
            </button>

            <button onClick={fetchProducts}
              className="p-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-500 rounded-lg"
              title="Refresh table">
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {/* Summary bar */}
        <div className="px-4 sm:px-6 py-2 bg-orange-50 border-t border-orange-100 flex flex-wrap gap-4 items-center text-sm">
          <span className="text-gray-600">
            <span className="font-semibold text-gray-900">{products.length}</span> products
            {search && ` · ${sorted.length} matching`}
          </span>

          {compareableCount > 0 && (
            <span className="text-gray-600">
              GIMME cheaper on{' '}
              <span className="font-semibold text-green-700">{gimmeCount}</span>
              {' '}of{' '}
              <span className="font-semibold">{compareableCount}</span>
              {' '}comparable items
            </span>
          )}

          {/* Last scraped timestamp */}
          {lastScrapedAt && (
            <span className="flex items-center gap-1 text-gray-500 ml-auto">
              <Clock size={12} />
              Prices last scraped: <span className="font-medium text-gray-700">{timeAgo(lastScrapedAt)}</span>
            </span>
          )}

          {selected.size > 0 && (
            <button onClick={deleteBulk}
              className="ml-auto flex items-center gap-1.5 px-3 py-1 bg-red-50 hover:bg-red-100
                         text-red-600 text-sm font-medium rounded-lg border border-red-200 transition-colors">
              <Trash2 size={13} /> Delete {selected.size} selected
            </button>
          )}
        </div>
      </header>

      {/* ── Scrape progress bar ── */}
      {scrapeJob && (
        <div className="pt-3">
          <ScrapeProgress job={scrapeJob} onDone={() => setScrapeJob(null)} />
        </div>
      )}

      {/* ── Table ── */}
      <main className="px-4 sm:px-6 py-4">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="table-container">
            {loading ? (
              <div className="flex items-center justify-center h-64 text-gray-400">
                <RefreshCw size={20} className="animate-spin mr-2" /> Loading…
              </div>
            ) : sorted.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-gray-400 gap-3">
                <div className="text-5xl">🍺</div>
                <div className="text-lg font-medium text-gray-500">
                  {search ? 'No products match your search' : 'No products yet'}
                </div>
                <div className="text-sm">
                  {search
                    ? <button onClick={() => setSearch('')} className="text-orange-500 hover:underline">Clear search</button>
                    : <button onClick={() => setShowModal(true)} className="text-orange-500 hover:underline">Add your first product</button>}
                </div>
              </div>
            ) : (
              <table className="price-table">
                <thead>
                  <tr>
                    <th className="w-10 px-3 py-3 sticky top-0 bg-white border-b-2 border-gray-200 z-10">
                      <input type="checkbox"
                        checked={selected.size === sorted.length && sorted.length > 0}
                        onChange={toggleAll}
                        className="rounded border-gray-300 text-orange-500 focus:ring-orange-400" />
                    </th>
                    <Th col="name" className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 min-w-[180px] px-3 py-3 text-left font-semibold text-gray-600 whitespace-nowrap select-none cursor-pointer">
                      Product Name
                    </Th>
                    {STORES.map(s => (
                      <Th key={s.key} col={`${s.key}_price`}
                          className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 min-w-[130px] px-3 py-3 text-left font-semibold text-gray-600 whitespace-nowrap select-none cursor-pointer">
                        {s.label}
                      </Th>
                    ))}
                    <Th col="gimme_price"
                        className="gimme-col-header sticky top-0 z-10 min-w-[130px] px-3 py-3 whitespace-nowrap select-none cursor-pointer">
                      🍺 GIMME
                    </Th>
                    <th className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 w-20 px-3 py-3 text-right text-gray-500 font-semibold text-sm">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(product => (
                    <tr key={product.id} className={selected.has(product.id) ? 'bg-orange-50/60' : ''}>
                      <td className="px-3 py-2.5">
                        <input type="checkbox" checked={selected.has(product.id)} onChange={() => toggleOne(product.id)}
                          className="rounded border-gray-300 text-orange-500 focus:ring-orange-400" />
                      </td>
                      <td className="px-3 py-2.5 font-medium text-gray-900 max-w-[220px]">
                        <div className="truncate" title={product.name}>{product.name}</div>
                        <div className="text-xs text-gray-400 mt-0.5 font-normal flex items-center gap-1">
                          {product.last_scraped_at
                            ? <><Clock size={10} />{timeAgo(product.last_scraped_at)}</>
                            : <span>{product.updated_at ? new Date(product.updated_at + 'Z').toLocaleDateString() : ''}</span>}
                        </div>
                      </td>
                      {STORES.map(s => (
                        <StorePriceCell key={s.key} product={product} storeKey={s.key} />
                      ))}
                      <GimmePriceCell product={product} />
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => { setEditProduct(product); setShowModal(true); }}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                            title="Edit">
                            <Edit2 size={14} />
                          </button>
                          <button onClick={() => deleteOne(product.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            title="Delete">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Legend */}
        {!loading && sorted.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
            <div className="flex items-center gap-1.5"><span className="badge-cheaper">+X%</span> Competitor more expensive (GIMME wins)</div>
            <div className="flex items-center gap-1.5"><span className="badge-expensive">-X%</span> Competitor cheaper (GIMME pricier)</div>
            <div className="flex items-center gap-1.5"><TrendingDown size={12} className="text-green-600" /> Price dropped this week</div>
            <div className="flex items-center gap-1.5"><TrendingUp size={12} className="text-red-600" /> Price increased this week</div>
            <div className="ml-auto text-gray-400">
              <Zap size={11} className="inline mr-1" />Prices auto-refresh every Monday 7am NZST
            </div>
          </div>
        )}
      </main>

      {showModal && (
        <AddItemModal product={editProduct} onSave={handleSave}
          onClose={() => { setShowModal(false); setEditProduct(null); }} />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
