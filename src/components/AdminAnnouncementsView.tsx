import { useState, type FormEvent } from 'react';
import { Megaphone, Send, Trash2 } from 'lucide-react';
import type { CustomerAnnouncement } from '../types/aura';

interface Props {
  announcements: CustomerAnnouncement[];
  backendConnected: boolean;
  onCreate: (title: string, body: string) => Promise<void>;
  onSetPublished: (id: string, isPublished: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function AdminAnnouncementsView({ announcements, backendConnected, onCreate, onSetPublished, onDelete }: Props) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busyId, setBusyId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await onCreate(title, body);
      setTitle('');
      setBody('');
      setNotice('Announcement published to the customer page.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Announcement could not be published.');
    } finally {
      setSaving(false);
    }
  };

  const togglePublished = async (announcement: CustomerAnnouncement) => {
    setBusyId(announcement.id);
    setError('');
    setNotice('');
    try {
      await onSetPublished(announcement.id, !announcement.isPublished);
      setNotice(announcement.isPublished ? 'Announcement hidden from customers.' : 'Announcement published to customers.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Announcement status could not be changed.');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (announcement: CustomerAnnouncement) => {
    setBusyId(announcement.id);
    setError('');
    setNotice('');
    try {
      await onDelete(announcement.id);
      setNotice('Announcement deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Announcement could not be deleted.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="announcement-workspace">
      <form className="dashboard-panel announcement-editor" onSubmit={(event) => { void submit(event); }}>
        <div className="panel-heading"><div><h2>Send a customer announcement</h2><p>Published notices appear on the customer portal.</p></div><Megaphone size={19} /></div>
        {!backendConnected && <p className="announcement-warning" role="status">Connect Supabase and apply the customer announcements migration to publish notices.</p>}
        <label htmlFor="announcement-title">Title</label>
        <input id="announcement-title" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} required placeholder="For example: Scheduled network maintenance" />
        <label htmlFor="announcement-body">Message</label>
        <textarea id="announcement-body" maxLength={1200} rows={5} value={body} onChange={(event) => setBody(event.target.value)} required placeholder="Write a clear update for K NET customers." />
        {error && <p className="announcement-error" role="alert">{error}</p>}
        {notice && <p className="announcement-notice" role="status">{notice}</p>}
        <div className="announcement-editor-footer"><small>{body.length}/1200 characters</small><button type="submit" disabled={saving || !backendConnected}><Send size={14} />{saving ? 'Publishing…' : 'Publish announcement'}</button></div>
      </form>

      <article className="dashboard-panel announcement-list-panel">
        <div className="panel-heading"><div><h2>Announcements</h2><p>{announcements.filter((item) => item.isPublished).length} visible to customers · {announcements.length} total</p></div></div>
        <div className="announcement-list">
          {announcements.map((announcement) => (
            <div className="announcement-row" key={announcement.id}>
              <div><span className={`console-status ${announcement.isPublished ? 'completed' : 'expired'}`}>{announcement.isPublished ? 'Published' : 'Hidden'}</span><strong>{announcement.title}</strong><p>{announcement.body}</p><small>{announcement.createdAt}</small></div>
              <div className="announcement-row-actions">
                <button type="button" disabled={busyId === announcement.id} onClick={() => { void togglePublished(announcement); }}>{announcement.isPublished ? 'Hide' : 'Publish'}</button>
                <button type="button" className="announcement-delete" aria-label={`Delete ${announcement.title}`} disabled={busyId === announcement.id} onClick={() => { void remove(announcement); }}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {!announcements.length && <p className="empty-table">No announcements yet. Publish one to show a notice on the customer page.</p>}
        </div>
      </article>
    </section>
  );
}
