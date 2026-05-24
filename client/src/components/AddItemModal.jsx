import React, { useState, useEffect } from 'react';
import { X, AlertCircle } from 'lucide-react';

const STORES = [
  { key: 'superliquor_price',   label: 'SuperLiquor',    placeholder: 'e.g. 29.99' },
  { key: 'liquorland_price',    label: 'Liquorland',     placeholder: 'e.g. 31.00' },
  { key: 'thirstyliquor_price', label: 'Thirsty Liquor', placeholder: 'e.g. 28.50' },
  { key: 'bottleo_price',       label: 'The Bottle-O',   placeholder: 'e.g. 30.00' },
  { key: 'gimme_price',         label: '🍺 GIMME',       placeholder: 'e.g. 26.99', highlight: true },
];

const EMPTY = {
  name: '',
  superliquor_price: '',
  liquorland_price: '',
  thirstyliquor_price: '',
  bottleo_price: '',
  gimme_price: '',
};

export default function AddItemModal({ product, onSave, onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const isEdit = Boolean(product);

  useEffect(() => {
    if (product) {
      setForm({
        name:               product.name             || '',
        superliquor_price:  product.superliquor_price  != null ? String(product.superliquor_price)  : '',
        liquorland_price:   product.liquorland_price   != null ? String(product.liquorland_price)   : '',
        thirstyliquor_price:product.thirstyliquor_price!= null ? String(product.thirstyliquor_price): '',
        bottleo_price:      product.bottleo_price      != null ? String(product.bottleo_price)      : '',
        gimme_price:        product.gimme_price        != null ? String(product.gimme_price)        : '',
      });
    } else {
      setForm(EMPTY);
    }
  }, [product]);

  const handleChange = (key, value) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Product name is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(form);
    } catch (err) {
      setError(err.message || 'Failed to save');
      setSaving(false);
    }
  };

  // Close on Escape
  useEffect(() => {
    const handle = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              {isEdit ? 'Edit Product' : 'Add New Product'}
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Leave prices blank if unknown
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          {/* Product Name */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Product Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.name}
              onChange={e => handleChange('name', e.target.value)}
              placeholder="e.g. Johnnie Walker Black Label 1L"
              autoFocus
              className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm
                         focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent"
            />
          </div>

          {/* Price fields */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
              Prices (NZD)
            </div>
            {STORES.map(store => (
              <div key={store.key} className={store.highlight ? 'rounded-lg border border-orange-200 bg-orange-50 p-3' : ''}>
                <label className={`block text-sm font-medium mb-1.5 ${store.highlight ? 'text-orange-700' : 'text-gray-700'}`}>
                  {store.label}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form[store.key]}
                    onChange={e => handleChange(store.key, e.target.value)}
                    placeholder={store.placeholder}
                    className={`w-full pl-7 pr-3 py-2.5 border rounded-lg text-sm
                               focus:outline-none focus:ring-2 focus:border-transparent
                               ${store.highlight
                                 ? 'border-orange-300 bg-white focus:ring-orange-400'
                                 : 'border-gray-200 bg-white focus:ring-orange-400'}`}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
              <AlertCircle size={15} className="flex-shrink-0" />
              {error}
            </div>
          )}

          {/* Buttons */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-gray-200 text-gray-700 text-sm
                         font-medium rounded-lg hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white
                         text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
