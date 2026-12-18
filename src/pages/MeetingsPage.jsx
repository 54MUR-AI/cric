import { useState } from 'react'
import { useMeetings } from '../hooks/useMeetings'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import EmptyState from '../components/ui/EmptyState'
import ModalOverlay from '../components/ui/ModalOverlay'
import { useEscapeKey } from '../components/ui/useEscapeKey'
import { useToast } from '../components/ui/Toast'
import { formatDate } from '../lib/utils'
import { Plus, ChevronUp, ChevronDown, Search } from 'lucide-react'

function minutesSourceUrl(value) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {
    return null
  }
  return null
}

function MeetingMinutesPanel({ minutes }) {
  if (!minutes?.length) return null
  return (
    <div className="mb-5 space-y-3">
      {minutes.map((entry) => {
        const sourceUrl = minutesSourceUrl(entry.source_url)
        const hasText = Boolean(entry.summary || entry.body)
        return (
          <section key={entry.id} className="rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50/80 dark:bg-stone-950/40 p-4">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-sm font-semibold text-stone-800 dark:text-stone-200">Minutes</h3>
              {entry.status === 'draft' && (
                <span className="text-xs font-medium text-stone-500 dark:text-stone-400 bg-stone-200/70 dark:bg-stone-800 rounded-full px-2 py-0.5">Draft</span>
              )}
            </div>
            {entry.summary && <p className="text-sm text-stone-700 dark:text-stone-300">{entry.summary}</p>}
            {entry.body && (
              <div className={`text-sm text-stone-600 dark:text-stone-400 whitespace-pre-wrap break-words leading-relaxed ${entry.summary ? 'mt-3' : ''}`}>
                {entry.body}
              </div>
            )}
            {!hasText && <p className="text-sm text-stone-400 dark:text-stone-500">No minutes text yet.</p>}
            {(entry.received_at || sourceUrl) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-stone-400 dark:text-stone-500">
                {entry.received_at && <span>Received {formatDate(entry.received_at)}</span>}
                {sourceUrl && (
                  <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-emerald-700 dark:text-emerald-400 hover:underline">Source</a>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

export default function MeetingsPage() {
  const { meetings, loading, createMeeting, deleteMeeting, getMeetingWithItems } = useMeetings()
  const { user, isAdmin } = useAuth()
  const toast = useToast()
  const [selectedMeetingId, setSelectedMeetingId] = useState(null)
  const [meetingDetail, setMeetingDetail] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({ title: '', date: '', location: '' })
  const [agendaItems, setAgendaItems] = useState([{ title: '', description: '', proposer: '', seconder: '' }])
  const [search, setSearch] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)

  useEscapeKey(() => { setMeetingDetail(null); setSelectedMeetingId(null) }, !!meetingDetail)
  useEscapeKey(() => setShowForm(false), showForm)

  const filtered = meetings.filter(m =>
    !search || m.title.toLowerCase().includes(search.toLowerCase())
  )

  async function openMeeting(id) {
    setSelectedMeetingId(id)
    try {
      const detail = await getMeetingWithItems(id)
      if (!detail) {
        toast.error('Could not open meeting')
        setSelectedMeetingId(null)
        return
      }
      setMeetingDetail(detail)
    } catch (err) {
      console.error('Failed to open meeting:', err)
      toast.error('Could not open meeting')
      setSelectedMeetingId(null)
    }
  }

  function addAgendaItem() {
    setAgendaItems([...agendaItems, { title: '', description: '', proposer: '', seconder: '' }])
  }

  function updateAgendaItem(idx, field, value) {
    const updated = [...agendaItems]
    updated[idx][field] = value
    setAgendaItems(updated)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    try {
      const meeting = await createMeeting({ ...formData, created_by: user.id })
      if (!meeting) return
      const items = agendaItems.filter((a) => a.title.trim())
      for (let i = 0; i < items.length; i++) {
        const { error } = await supabase.from('meeting_agenda_items').insert({ ...items[i], meeting_id: meeting.id, sort_order: i })
        if (error) {
          console.error('Failed to insert agenda item:', error)
          toast.error('Failed to add agenda item')
        }
      }
      setShowForm(false)
    } catch (err) {
      console.error('Failed to create meeting:', err)
      toast.error('Failed to create meeting')
    }
  }

  async function handleDeleteMeeting() {
    if (!confirmDelete) return
    await deleteMeeting(confirmDelete.id)
    setConfirmDelete(null)
    setMeetingDetail(null)
    setSelectedMeetingId(null)
  }

  const outcomeColors = { passed: 'text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/20', failed: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/20', tabled: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20' }

  if (loading) return <div className="text-stone-500 dark:text-stone-400">Loading...</div>

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-200">Meetings</h1>
        <Button onClick={() => { setFormData({ title: '', date: '', location: '' }); setAgendaItems([{ title: '', description: '', proposer: '', seconder: '' }]); setShowForm(true) }}>
          <Plus className="h-4 w-4 mr-1" /> New Meeting
        </Button>
      </div>

      {meetings.length > 0 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
          <input
            type="text"
            placeholder="Search meetings..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 pl-9 pr-3 py-2 text-sm text-stone-800 dark:text-stone-200"
          />
        </div>
      )}

      <div className="space-y-2">
        {filtered.map((m) => (
          <div key={m.id} className={`rounded-lg bg-white dark:bg-stone-900 p-4 shadow-sm dark:shadow-black/20 border cursor-pointer transition-colors ${selectedMeetingId === m.id ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-stone-200 dark:border-stone-700 hover:border-emerald-300'}`} onClick={() => openMeeting(m.id)}>
            <div className="flex justify-between items-start">
              <div>
                <span className="font-medium text-stone-800 dark:text-stone-200">{m.title}</span>
                <span className="text-xs text-stone-400 dark:text-stone-500 ml-2">{formatDate(m.date)}</span>
              </div>
              {m.location && <span className="text-xs text-stone-400 dark:text-stone-500">{m.location}</span>}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <EmptyState icon="fileText" title={search ? 'No matches' : 'No meetings yet'} description={search ? 'Try a different search term.' : 'Click "New Meeting" to record the first one.'} />
        )}
      </div>

      {meetingDetail && (
        <ModalOverlay onClose={() => { setMeetingDetail(null); setSelectedMeetingId(null) }}>
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-xl dark:shadow-black/30">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-xl font-bold text-stone-800 dark:text-stone-200">{meetingDetail.title}</h2>
                <p className="text-sm text-stone-400 dark:text-stone-500">{formatDate(meetingDetail.date)}{meetingDetail.location ? ` · ${meetingDetail.location}` : ''}</p>
              </div>
              <div className="flex gap-2 shrink-0">
                {isAdmin && <Button variant="danger" size="sm" onClick={() => setConfirmDelete(meetingDetail)}>Delete</Button>}
                <Button variant="ghost" size="sm" onClick={() => { setMeetingDetail(null); setSelectedMeetingId(null) }}>Close</Button>
              </div>
            </div>

            <MeetingMinutesPanel minutes={meetingDetail.minutes} />

            <div className="space-y-3">
              {meetingDetail.minutes?.length > 0 && meetingDetail.agenda_items.length > 0 && (
                <h3 className="text-sm font-semibold text-stone-800 dark:text-stone-200">Agenda</h3>
              )}
              {meetingDetail.agenda_items.map((item, idx) => (
                <div key={item.id} className="rounded-lg border border-stone-200 dark:border-stone-700 p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <span className="text-xs text-stone-400 dark:text-stone-500 font-mono mt-0.5 shrink-0">{idx + 1}.</span>
                      <h3 className="font-medium text-stone-800 dark:text-stone-200">{item.title}</h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-2">
                      {meetingDetail.agenda_items.length > 1 && (
                        <>
                          <button onClick={async () => { const items = [...meetingDetail.agenda_items]; if (idx === 0) return; [items[idx - 1], items[idx]] = [items[idx], items[idx - 1]]; const updated = items.map((it, i) => ({ ...it, sort_order: i })); setMeetingDetail({ ...meetingDetail, agenda_items: updated }); for (const it of updated) { await supabase.from('meeting_agenda_items').update({ sort_order: it.sort_order }).eq('id', it.id) } }} className="text-stone-300 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-400 transition-colors" aria-label="Move up"><ChevronUp className="h-4 w-4" /></button>
                          <button onClick={async () => { const items = [...meetingDetail.agenda_items]; if (idx === items.length - 1) return; [items[idx], items[idx + 1]] = [items[idx + 1], items[idx]]; const updated = items.map((it, i) => ({ ...it, sort_order: i })); setMeetingDetail({ ...meetingDetail, agenda_items: updated }); for (const it of updated) { await supabase.from('meeting_agenda_items').update({ sort_order: it.sort_order }).eq('id', it.id) } }} className="text-stone-300 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-400 transition-colors" aria-label="Move down"><ChevronDown className="h-4 w-4" /></button>
                        </>
                      )}
                      {item.outcome && <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${outcomeColors[item.outcome]}`}>{item.outcome}</span>}
                    </div>
                  </div>
                  {item.description && <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">{item.description}</p>}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-stone-500 dark:text-stone-400">
                    {item.proposer && <span>Proposed by: {item.proposer}</span>}
                    {item.seconder && <span>Seconded by: {item.seconder}</span>}
                  </div>
                  {(item.vote_yes > 0 || item.vote_no > 0 || item.vote_abstain > 0) && (
                    <div className="flex gap-3 mt-2 text-xs font-medium">
                      <span className="text-green-700 dark:text-green-400">{item.vote_yes} yes</span>
                      <span className="text-red-700 dark:text-red-400">{item.vote_no} no</span>
                      <span className="text-stone-400 dark:text-stone-500">{item.vote_abstain} abstain</span>
                    </div>
                  )}
                </div>
              ))}
              {meetingDetail.agenda_items.length === 0 && <p className="text-sm text-stone-400 dark:text-stone-500">No agenda items</p>}
            </div>
          </div>
        </ModalOverlay>
      )}

      {showForm && (
        <ModalOverlay onClose={() => setShowForm(false)}>
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-xl dark:shadow-black/30">
            <h2 className="text-lg font-semibold text-stone-800 dark:text-stone-200 mb-4">New Meeting</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">Title</label>
                <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm" placeholder="2026 Annual Meeting" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">Date</label>
                  <input type="date" value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">Location</label>
                  <input type="text" value={formData.location} onChange={(e) => setFormData({ ...formData, location: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm" />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-stone-700 dark:text-stone-300">Agenda Items</label>
                  <button type="button" onClick={addAgendaItem} className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline">+ Add item</button>
                </div>
                <div className="space-y-3">
                  {agendaItems.map((item, idx) => (
                    <div key={idx} className="rounded border border-stone-200 dark:border-stone-700 p-3 space-y-2">
                      <input type="text" value={item.title} onChange={(e) => updateAgendaItem(idx, 'title', e.target.value)} placeholder="Item title" className="w-full rounded border border-stone-200 dark:border-stone-700 px-2 py-1 text-sm" />
                      <textarea value={item.description} onChange={(e) => updateAgendaItem(idx, 'description', e.target.value)} placeholder="Description (optional)" className="w-full rounded border border-stone-200 dark:border-stone-700 px-2 py-1 text-sm" rows={1} />
                      <div className="grid grid-cols-2 gap-2">
                        <input type="text" value={item.proposer} onChange={(e) => updateAgendaItem(idx, 'proposer', e.target.value)} placeholder="Proposer" className="rounded border border-stone-200 dark:border-stone-700 px-2 py-1 text-sm" />
                        <input type="text" value={item.seconder} onChange={(e) => updateAgendaItem(idx, 'seconder', e.target.value)} placeholder="Seconder" className="rounded border border-stone-200 dark:border-stone-700 px-2 py-1 text-sm" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 justify-end">
                <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>Cancel</Button>
                <Button type="submit">Create Meeting</Button>
              </div>
            </form>
          </div>
        </ModalOverlay>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete meeting?"
        message="This will permanently delete this meeting, its agenda, and its minutes."
        onConfirm={handleDeleteMeeting}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  )
}
