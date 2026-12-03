import { useEffect, useState, type FormEvent } from 'react';
import type { WifiTierPlan } from '../types/aura';
import { formatKsh } from './KshCurrency';

interface AdminPackageManagementViewProps {
  plans: WifiTierPlan[];
  onSavePlan: (plan: WifiTierPlan) => Promise<void>;
  onRemovePlan: (planId: string) => Promise<void>;
}

type PlanFields = Omit<WifiTierPlan, 'id'> & { id: string };

const emptyPlan: PlanFields = {
  id: '', name: '', priceKsh: 0, durationLabel: '', durationHours: 1,
  downlinkMbps: 10, uplinkMbps: 5, deviceLimit: 1,
};

export function AdminPackageManagementView({ plans, onSavePlan, onRemovePlan }: AdminPackageManagementViewProps) {
  const [selectedId, setSelectedId] = useState(plans[0]?.id ?? '');
  const [fields, setFields] = useState<PlanFields>(plans[0] ?? emptyPlan);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    if (creating) return;
    const selected = plans.find((plan) => plan.id === selectedId) ?? plans[0];
    if (selected) {
      setSelectedId(selected.id);
      setFields(selected);
    }
  }, [plans, selectedId, creating]);

  const selectPlan = (id: string) => {
    const selected = plans.find((plan) => plan.id === id);
    if (!selected) return;
    setSelectedId(id);
    setFields(selected);
    setCreating(false);
    setMessage('');
  };

  const startNewPlan = () => {
    setCreating(true);
    setSelectedId('');
    setFields(emptyPlan);
    setMessage('');
  };

  const updateField = <K extends keyof PlanFields>(key: K, value: PlanFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = (fields.id || fields.name).trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!id) {
      setError(true);
      setMessage('Enter a package name.');
      return;
    }
    const plan = { ...fields, id, name: fields.name.trim(), durationLabel: fields.durationLabel.trim() };
    setSaving(true);
    setMessage('');
    try {
      await onSavePlan(plan);
      setSelectedId(id);
      setCreating(false);
      setError(false);
      setMessage('Package saved. Customers will see the updated plan.');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'Package could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (plan: WifiTierPlan) => {
    const confirmed = window.confirm(
      `Remove “${plan.name}” from the customer packages? Existing transactions and vouchers will be kept.`,
    );
    if (!confirmed) return;
    setRemovingId(plan.id);
    setMessage('');
    try {
      await onRemovePlan(plan.id);
      const remainingPlans = plans.filter((item) => item.id !== plan.id);
      if (selectedId === plan.id) {
        const nextPlan = remainingPlans[0];
        setSelectedId(nextPlan?.id ?? '');
        setFields(nextPlan ?? emptyPlan);
        setCreating(false);
      }
      setError(false);
      setMessage(`${plan.name} was removed from customer packages. Existing records were kept.`);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'Package could not be removed.');
    } finally {
      setRemovingId('');
    }
  };

  return (
    <section className="admin-package-manager" aria-label="Package management">
      <div className="admin-package-catalog dashboard-panel">
        <div className="panel-heading">
          <div><h2>Internet packages</h2><p>{plans.length} active package{plans.length === 1 ? '' : 's'} shown to customers</p></div>
          <button type="button" className="quick-action-button" onClick={startNewPlan}>Add package</button>
        </div>
        <div className="admin-package-list">
          {plans.map((plan) => (
            <div className="admin-package-entry" key={plan.id}>
              <button
                type="button"
                className={`admin-package-option${!creating && selectedId === plan.id ? ' is-selected' : ''}`}
                aria-pressed={!creating && selectedId === plan.id}
                onClick={() => selectPlan(plan.id)}
              >
                <span><strong>{plan.name}</strong><small>{plan.durationLabel} · up to {plan.deviceLimit} device{plan.deviceLimit === 1 ? '' : 's'}</small></span>
                <b>{formatKsh(plan.priceKsh)}</b>
              </button>
              <button
                type="button"
                className="admin-package-remove"
                aria-label={`Remove ${plan.name} package`}
                disabled={saving || removingId === plan.id}
                onClick={() => { void remove(plan); }}
              >
                {removingId === plan.id ? 'Removing…' : 'Remove'}
              </button>
            </div>
          ))}
          {!plans.length && <p className="empty-table">No active packages yet.</p>}
        </div>
      </div>

      <form className="admin-package-editor dashboard-panel" onSubmit={save}>
        <div className="panel-heading">
          <div><h2>{creating ? 'Create a package' : 'Package details'}</h2><p>These details appear on the customer page.</p></div>
        </div>
        <label htmlFor="package-name">Package name</label>
        <input id="package-name" value={fields.name} onChange={(event) => updateField('name', event.target.value)} required maxLength={40} />
        <div className="admin-package-fields">
          <label>Price (KSh)<input type="number" min="1" step="1" value={fields.priceKsh || ''} onChange={(event) => updateField('priceKsh', Number(event.target.value))} required /></label>
          <label>Duration label<input value={fields.durationLabel} onChange={(event) => updateField('durationLabel', event.target.value)} placeholder="e.g. 1 day" required maxLength={30} /></label>
          <label>Duration (hours)<input type="number" min="1" step="1" value={fields.durationHours || ''} onChange={(event) => updateField('durationHours', Number(event.target.value))} required /></label>
          <label>Download (Mbps)<input type="number" min="1" step="1" value={fields.downlinkMbps || ''} onChange={(event) => updateField('downlinkMbps', Number(event.target.value))} required /></label>
          <label>Upload (Mbps)<input type="number" min="1" step="1" value={fields.uplinkMbps || ''} onChange={(event) => updateField('uplinkMbps', Number(event.target.value))} required /></label>
          <label>Device limit<input type="number" min="1" step="1" value={fields.deviceLimit || ''} onChange={(event) => updateField('deviceLimit', Number(event.target.value))} required /></label>
        </div>
        {message && <p className={error ? 'managed-customer-message is-error' : 'managed-customer-message'} role={error ? 'alert' : 'status'}>{message}</p>}
        <button type="submit" className="quick-action-button" disabled={saving || Boolean(removingId)}>{saving ? 'Saving…' : creating ? 'Create package' : 'Save changes'}</button>
      </form>
    </section>
  );
}
