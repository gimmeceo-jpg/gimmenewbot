import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import {
  Search, Plus, Upload, Trash2, ChevronUp, ChevronDown,
  ChevronsUpDown, RefreshCw, Camera, X, Check, AlertCircle,
  TrendingDown, TrendingUp, Minus, Edit2, Download
} from 'lucide-react';
import AddItemModal from './AddItemModal.jsx';

// ── Constants ─────────────────────────────────────────────────────────────────
const STORES = [
  { key: 'superliquor',   label: 'SuperLiquor',    url: 'superliquor.co.nz' },
  { key: 'liquorland',    label: 'Liquorland',      url: 'liquorland.co.nz' },
  { key: 'thirstyliquor', label: 'Thirsty Liquor',  url: 'thirtstyliquor.co.nz' },
  { key: 'bottleo',       label: 'The Bottle-O',    url: 'thebottleo.co.nz' },
];

const API = '/api/products';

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

function CompBadge({ competitor, gimme }) {
  const diff = pctDiff(competitor, gimme);
  if (diff === null) return null;
  const abs = Math.abs(diff).toFixed(1);
  if (Math.abs(diff) < 0.05) {
    return <span className="badge-same">={abs}%</span>;
  }
  if (diff > 0) {
    // competitor more expensive → GIMME cheaper → green
    return <span className="badge-cheaper">+{abs}%</span>;
  }
  // competitor cheaper → GIMME more expensive → red
  return <span className="badge-expensive">-{abs}%</span>;
}

function WeeklyChange({ current, last }) {
  const pct = weeklyChange(current, last);
  if (pct === null) return <span className="change-neutral text-xs">–</span>;
  if (Math.abs(pct) < 0.05) {
    return <span className="change-neutral flex items-center gap-0.5"><Minus size={10} />0%</span>;
  }
  if (pct < 0) {
    return (
      <span className="change-down flex items-center gap-0.5">
        <TrendingDown size={11} />{Math.abs(pct).toFixed(1)}%
      </span>
    );
  }
  return (
    <span className="change-up flex items-center gap-0.5">
      <TrendingUp size={11} />+{pct.toFixed(1)}%
    </span>
  );
}

function SortIcon({ col, sortBy, sortDir }) {
  if (sortBy !== col) return <ChevronsUpDown size={13} className="ml-1 text-gray-300" />;
  return sortDir === 'asc'
    ? <ChevronUp size={13} className="ml-1 text-orange-500" />
    : <ChevronDown size={13} className="ml-1 text-orange-500" />;
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ message, type, onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [onClose]);

  const colors = {
    success: 'bg-green-600',
    error:   'bg-red-600',
    info:    'bg-blue-600',
  };

  return (
    <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-lg text-white shadow-xl text-sm ${colors[type] || colors.info}`}>
      {type === 'error' ? <AlertCircle size={16} /> : <Check size={16} />}
      <span>{message}</span>
      <button onClick={onClose} className="ml-2 opacity-70 hover:opacity-100"><X size={14} /></button>
    </div>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [selected, setSelected] = useState(new Set());
  const [showModal, setShowModal] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const fileInputRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);

  // ── Data fetching ─────────────────────────────────────────────────────────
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

  // ── Sorting ───────────────────────────────────────────────────────────────
  const handleSort = (col) => {
    if (sortBy === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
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

  // ── Summary stats ─────────────────────────────────────────────────────────
  const gimmeCount = products.filter(p => {
    if (p.gimme_price == null) return false;
    const competitors = STORES.map(s => p[`${s.key}_price`]).filter(v => v != null);
    if (competitors.length === 0) return false;
    return competitors.every(c => p.gimme_price <= c);
  }).length;

  const compareableCount = products.filter(p => {
    if (p.gimme_price == null) return false;
    return STORES.some(s => p[`${s.key}_price`] != null);
  }).length;

  // ── Selection ─────────────────────────────────────────────────────────────
  const toggleAll = () => {
    if (selected.size === sorted.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(sorted.map(p => p.id)));
    }
  };

  const toggleOne = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const deleteOne = async (id) => {
    if (!window.confirm('Delete this product?')) return;
    try {
      await axios.delete(`${API}/${id}`);
      setProducts(prev => prev.filter(p => p.id !== id));
      setSelected(prev => { const n = new Set(prev); n.delete(id); return n; });
      showToast('Product deleted');
    } catch (err) {
      showToast(err.response?.data?.error || 'Delete failed', 'error');
    }
  };

  const deleteBulk = async () => {
    if (selected.size === 0) return;
    if (!window.confirm(`Delete ${selected.size} product(s)?`)) return;
    try {
      await axios.delete(`${API}/bulk`, { data: { ids: [...selected] } });
      setProducts(prev => prev.filter(p => !selected.has(p.id)));
      setSelected(new Set());
      showToast(`${selected.size} product(s) deleted`);
    } catch (err) {
      showToast(err.response?.data?.error || 'Bulk delete failed', 'error');
    }
  };

  // ── CSV Upload ────────────────────────────────────────────────────────────
  const handleCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await axios.post(`${API}/bulk`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      showToast(`CSV imported: ${data.processed} rows processed`);
      fetchProducts();
    } catch (err) {
      showToast(err.response?.data?.error || 'CSV upload failed', 'error');
    } finally {
      e.target.value = '';
    }
  };

  // ── Weekly Snapshot ───────────────────────────────────────────────────────
  const triggerSnapshot = async () => {
    setSnapshotLoading(true);
    try {
      const { data } = await axios.post(`${API}/snapshot`);
      showToast(`Snapshot saved for week ${data.week} (${data.snapshots_saved} products)`);
      fetchProducts();
    } catch (err) {
      showToast(err.response?.data?.error || 'Snapshot failed', 'error');
    } finally {
      setSnapshotLoading(false);
    }
  };

  // ── CSV Download template ─────────────────────────────────────────────────
  const downloadTemplate = () => {
    const header = 'product_name,superliquor_price,liquorland_price,thirstyliquor_price,bottleo_price,gimme_price\n';
    const example = 'Johnnie Walker Black Label 1L,79.99,82.00,78.50,81.00,75.00\n';
    const blob = new Blob([header + example], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'gimme_price_template.csv';
    a.click(); URL.revokeObjectURL(url);
  };

  // ── Save from modal ───────────────────────────────────────────────────────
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
    } catch (err) {
      throw new Error(err.response?.data?.error || 'Save failed');
    }
  };

  // ── Column header helper ──────────────────────────────────────────────────
  const Th = ({ col, children, className = '' }) => (
    <th
      onClick={() => handleSort(col)}
      className={`${className}`}
    >
      <div className="flex items-center gap-0.5">
        {children}
        <SortIcon col={col} sortBy={sortBy} sortDir={sortDir} />
      </div>
    </th>
  );

  // ── Store price cell ──────────────────────────────────────────────────────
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

  // ── GIMME price cell ──────────────────────────────────────────────────────
  const GimmePriceCell = ({ product }) => {
    const current = product.gimme_price;
    const last    = product.last_gimme_price;
    return (
      <td className="gimme-col-cell px-3 py-2.5 align-top">
        <div className="font-bold text-orange-700 text-base">{fmt(current)}</div>
        <div className="mt-0.5 flex items-center gap-1 text-orange-400 text-xs">
          <span>{fmt(last)}</span>
          <span>→</span>
          <WeeklyChange current={current} last={last} />
        </div>
      </td>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-full px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
          {/* Logo / Brand */}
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

            <button
              onClick={downloadTemplate}
              className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200
                         hover:bg-gray-50 text-gray-700 text-sm rounded-lg transition-colors"
              title="Download CSV template"
            >
              <Download size={15} /> Template
            </button>

            <button
              onClick={triggerSnapshot}
              disabled={snapshotLoading}
              className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-200
                         hover:bg-gray-50 text-gray-600 text-sm rounded-lg transition-colors disabled:opacity-50"
              title="Save current prices as weekly snapshot"
            >
              {snapshotLoading
                ? <RefreshCw size={15} className="animate-spin" />
                : <Camera size={15} />
              }
              Snapshot
            </button>

            <button
              onClick={fetchProducts}
              className="p-2 bg-white border border-gray-200 hover:bg-gray-50
                         text-gray-500 rounded-lg transition-colors"
              title="Refresh"
            >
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
              GIMME is cheaper on{' '}
              <span className="font-semibold text-green-700">{gimmeCount}</span>
              {' '}of{' '}
              <span className="font-semibold">{compareableCount}</span>
              {' '}comparable items
            </span>
          )}
          {selected.size > 0 && (
            <button
              onClick={deleteBulk}
              className="ml-auto flex items-center gap-1.5 px-3 py-1 bg-red-50 hover:bg-red-100
                         text-red-600 text-sm font-medium rounded-lg border border-red-200 transition-colors"
            >
              <Trash2 size={13} /> Delete {selected.size} selected
            </button>
          )}
        </div>
      </header>

      {/* Table */}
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
                    : <button onClick={() => setShowModal(true)} className="text-orange-500 hover:underline">Add your first product</button>
                  }
                </div>
              </div>
            ) : (
              <table className="price-table">
                <thead>
                  <tr>
                    {/* Checkbox */}
                    <th className="w-10 px-3 py-3 sticky top-0 bg-white border-b-2 border-gray-200 z-10">
                      <input
                        type="checkbox"
                        checked={selected.size === sorted.length && sorted.length > 0}
                        onChange={toggleAll}
                        className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                      />
                    </th>

                    {/* Product name */}
                    <Th col="name" className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 min-w-[180px]">
                      Product Name
                    </Th>

                    {/* Competitor stores */}
                    {STORES.map(s => (
                      <Th key={s.key} col={`${s.key}_price`}
                          className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 min-w-[130px]">
                        {s.label}
                      </Th>
                    ))}

                    {/* GIMME – highlighted */}
                    <Th col="gimme_price"
                        className="gimme-col-header sticky top-0 z-10 min-w-[130px]">
                      🍺 GIMME
                    </Th>

                    {/* Actions */}
                    <th className="sticky top-0 bg-white border-b-2 border-gray-200 z-10 w-20 px-3 py-3 text-right text-gray-500">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {sorted.map((product) => (
                    <tr key={product.id} className={selected.has(product.id) ? 'bg-orange-50/60' : ''}>
                      {/* Checkbox */}
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selected.has(product.id)}
                          onChange={() => toggleOne(product.id)}
                          className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                        />
                      </td>

                      {/* Name */}
                      <td className="px-3 py-2.5 font-medium text-gray-900 max-w-[220px]">
                        <div className="truncate" title={product.name}>{product.name}</div>
                        <div className="text-xs text-gray-400 mt-0.5 font-normal">
                          {product.updated_at
                            ? new Date(product.updated_at + 'Z').toLocaleDateString()
                            : ''}
                        </div>
                      </td>

                      {/* Competitor stores */}
                      {STORES.map(s => (
                        <StorePriceCell key={s.key} product={product} storeKey={s.key} />
                      ))}

                      {/* GIMME column */}
                      <GimmePriceCell product={product} />

                      {/* Actions */}
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => { setEditProduct(product); setShowModal(true); }}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50
                                       rounded transition-colors"
                            title="Edit"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            onClick={() => deleteOne(product.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50
                                       rounded transition-colors"
                            title="Delete"
                          >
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

        {/* Footer legend */}
        {!loading && sorted.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
            <div className="flex items-center gap-1.5">
              <span className="badge-cheaper">+X%</span>
              Competitor more expensive (GIMME wins)
            </div>
            <div className="flex items-center gap-1.5">
              <span className="badge-expensive">-X%</span>
              Competitor cheaper (GIMME more expensive)
            </div>
            <div className="flex items-center gap-1.5">
              <TrendingDown size={12} className="text-green-600" /> Price dropped this week
            </div>
            <div className="flex items-center gap-1.5">
              <TrendingUp size={12} className="text-red-600" /> Price increased this week
            </div>
            <div className="ml-auto text-gray-400">
              Sub-row: last snapshot → current price
            </div>
          </div>
        )}
      </main>

      {/* Add / Edit modal */}
      {showModal && (
        <AddItemModal
          product={editProduct}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditProduct(null); }}
        />
      )}

      {/* Toast */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
