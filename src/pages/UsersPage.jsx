import { useState, useEffect, useRef } from 'react'
import { supabase, SUPABASE_FUNCTIONS_URL, getAccessToken } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { useToast } from '../components/ui/Toast'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ModalOverlay from '../components/ui/ModalOverlay'
import { useEscapeKey } from '../components/ui/useEscapeKey'
import { useOfficers } from '../lib/OfficersContext'
import { Trash2, Mail, Plus, X, UserPlus, Check, PencilLine, Search } from 'lucide-react'
import Button from '../components/ui/Button'

const OFFICER_TITLES = ['President', 'Vice President', 'Treasurer', 'Secretary', 'Director']

export default function UsersPage() {
  const { isAdmin } = useAuth()
  const toast = useToast()
  const { officers, refreshOfficers } = useOfficers()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [sendingReset, setSendingReset] = useState(null)
  const [showAddOfficer, setShowAddOfficer] = useState(false)
  const [newOfficer, setNewOfficer] = useState({ profile_id: '', title: OFFICER_TITLES[0] })
  const [showAddUser, setShowAddUser] = useState(false)
  const [newUser, setNewUser] = useState({ email: '', password: '', display_name: '' })
  const [creating, setCreating] = useState(false)
  const [editingName, setEditingName] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [search, setSearch] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [confirmRemoveOfficer, setConfirmRemoveOfficer] = useState(null)

  useEscapeKey(() => setShowAddOfficer(false), showAddOfficer)
  useEscapeKey(() => setShowAddUser(false), showAddUser)
  const editRef = useRef(null)

  async function fetchAll() {
    const { data } = await supabase.from('profiles').select('*').order('display_name')
    setUsers(data || [])
    setLoading(false)
  }

  useEffect(() => { fetchAll() }, [])

  async function sendReset(email) {
    if (!email) { toast.error('No email on file for this user'); return }
    setSendingReset(email)
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}update-password`,
    })
    setSendingReset(null)
    if (error) { toast.error(error.message); return }
    toast.success('Password reset email sent')
  }

  async function removeOfficer(officer) {
    const { error } = await supabase.from('officers').delete().eq('id', officer.id)
    if (error) { toast.error(error.message); return }
    if (officer.title === 'Secretary') {
      // Demote only when this person no longer holds a Secretary row.
      // Another Secretary row (or a failed delete) must leave admin rights alone.
      const { data: remaining, error: remainingError } = await supabase
        .from('officers')
        .select('id')
        .eq('title', 'Secretary')
        .eq('profile_id', officer.profile_id)
        .limit(1)
      if (remainingError) {
        console.error('Failed to check remaining secretary rows:', remainingError)
        toast.error('Director removed but could not confirm admin status')
      } else if (!remaining?.length) {
        try {
          await setAdmin(officer.profile_id, false)
        } catch (err) {
          console.error('Failed to revoke admin:', err)
          toast.error('Director removed but admin revocation failed')
        }
      }
    }
    toast.info('Director removed')
    fetchAll()
    refreshOfficers()
  }

  async function callAdmin(action, payload) {
    const token = await getAccessToken()
    const r = await fetch(`${SUPABASE_FUNCTIONS_URL}/admin-operations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, ...payload }),
    })
    if (!r.ok) {
      const err = await r.json().catch(() => ({ error: r.statusText }))
      throw new Error(err.error || 'Admin operation failed')
    }
    return r.json()
  }

  async function setAdmin(profileId, grant) {
    await callAdmin('setAdmin', { profile_id: profileId, grant })
  }

  async function addOfficer() {
    if (!newOfficer.profile_id) return
    const { error } = await supabase.from('officers').insert({
      profile_id: newOfficer.profile_id,
      title: newOfficer.title,
      sort_order: officers.length,
    })
    if (error) { toast.error(error.message); return }
    if (newOfficer.title === 'Secretary') {
      // Promote the new Secretary only. People who still hold a Secretary
      // row keep admin; removing their row is what demotes them.
      try {
        await setAdmin(newOfficer.profile_id, true)
      } catch (err) {
        console.error('Failed to grant admin:', err)
        toast.error('Secretary assigned but admin grant failed')
        setShowAddOfficer(false)
        setNewOfficer({ profile_id: '', title: OFFICER_TITLES[0] })
        fetchAll()
        refreshOfficers()
        return
      }
    }
    toast.success(`${newOfficer.title} assigned`)
    setShowAddOfficer(false)
    setNewOfficer({ profile_id: '', title: OFFICER_TITLES[0] })
    fetchAll()
    refreshOfficers()
  }

  async function createUser() {
    if (!newUser.email || !newUser.password) return
    setCreating(true)
    try {
      await callAdmin('createUser', {
        email: newUser.email,
        password: newUser.password,
        display_name: newUser.display_name,
      })
      toast.success(`User ${newUser.email} created`)
      setShowAddUser(false)
      setNewUser({ email: '', password: '', display_name: '' })
      fetchAll()
    } catch (err) {
      toast.error(err.message)
    }
    setCreating(false)
  }

  async function updateDisplayName(userId, name) {
    const { error } = await supabase.from('profiles').update({ display_name: name }).eq('id', userId)
    if (error) { toast.error(error.message); return }
    toast.success('Name updated')
    setEditingName(null)
    await fetchAll()
    refreshOfficers()
  }

  useEffect(() => {
    if (editingName && editRef.current) editRef.current.focus()
  }, [editingName])

  if (!isAdmin) return <div className="text-stone-500 dark:text-stone-400">Access denied.</div>
  if (loading) return <div className="text-stone-500 dark:text-stone-400">Loading...</div>

  const assignedIds = new Set(officers.map(o => o.profile_id))
  const filteredUsers = users.filter(u =>
    !search || u.display_name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-200">Manage Users</h1>
        <Button onClick={() => setShowAddUser(true)}><UserPlus className="h-4 w-4 mr-1" /> Add User</Button>
      </div>

      <div className="rounded-lg bg-white dark:bg-stone-900 shadow-sm dark:shadow-black/20 border border-stone-200 dark:border-stone-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-stone-700 dark:text-stone-300">Board of Directors</h2>
          <Button size="sm" onClick={() => setShowAddOfficer(true)}>
            <Plus className="h-3 w-3 mr-1" /> Assign Director
          </Button>
        </div>
        {officers.length === 0 && <p className="text-sm text-stone-400 dark:text-stone-500">No directors assigned</p>}
        <div className="space-y-1.5">
          {officers.map((o) => (
            <div key={o.id} className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-stone-50 dark:hover:bg-stone-800">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-stone-800 dark:text-stone-200">{o.profile?.display_name || 'Unknown'}</span>
                <span className="text-stone-400 dark:text-stone-500">—</span>
                <span className="text-stone-600 dark:text-stone-400">{o.title}</span>
              </div>
              <button onClick={() => setConfirmRemoveOfficer(o)} className="p-1 rounded text-stone-400 dark:text-stone-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {showAddOfficer && (
        <ModalOverlay onClose={() => setShowAddOfficer(false)}>
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-xl dark:shadow-black/30">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-stone-800 dark:text-stone-200">Assign Director</h3>
              <button onClick={() => setShowAddOfficer(false)}><X className="h-4 w-4 text-stone-400 dark:text-stone-500" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Member</label>
                <select value={newOfficer.profile_id} onChange={e => setNewOfficer({ ...newOfficer, profile_id: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm">
                  <option value="">Select a member...</option>
                  {users.filter(u => !assignedIds.has(u.id)).map(u => (
                    <option key={u.id} value={u.id}>{u.display_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Title</label>
                <select value={newOfficer.title} onChange={e => setNewOfficer({ ...newOfficer, title: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm">
                  {OFFICER_TITLES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <Button variant="secondary" size="sm" onClick={() => setShowAddOfficer(false)}>Cancel</Button>
              <Button size="sm" onClick={addOfficer} disabled={!newOfficer.profile_id}>Assign</Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {showAddUser && (
        <ModalOverlay onClose={() => setShowAddUser(false)}>
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-xl dark:shadow-black/30">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-stone-800 dark:text-stone-200">Add User</h3>
              <button onClick={() => setShowAddUser(false)}><X className="h-4 w-4 text-stone-400 dark:text-stone-500" /></button>
            </div>
            <form onSubmit={e => { e.preventDefault(); createUser() }} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Email</label>
                <input type="email" required value={newUser.email} onChange={e => setNewUser({ ...newUser, email: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600" placeholder="user@example.com" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Temporary Password</label>
                <input type="text" required value={newUser.password} onChange={e => setNewUser({ ...newUser, password: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600" placeholder="Set a temporary password" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Display Name</label>
                <input type="text" value={newUser.display_name} onChange={e => setNewUser({ ...newUser, display_name: e.target.value })} className="w-full rounded-md border border-stone-300 dark:border-stone-600 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600" placeholder="Optional — defaults to email prefix" />
              </div>
              <div className="flex gap-2 justify-end pt-2">
                <Button variant="secondary" size="sm" type="button" onClick={() => setShowAddUser(false)}>Cancel</Button>
                <Button size="sm" type="submit" disabled={creating || !newUser.email || !newUser.password}>
                  {creating ? 'Creating...' : 'Create User'}
                </Button>
              </div>
            </form>
          </div>
        </ModalOverlay>
      )}

      <div className="rounded-lg bg-white dark:bg-stone-900 shadow-sm dark:shadow-black/20 border border-stone-200 dark:border-stone-700">
        <div className="p-3 border-b border-stone-200 dark:border-stone-700">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
            <input type="text" placeholder="Search by name or email..." value={search} onChange={e => setSearch(e.target.value)} className="w-full rounded-md border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 pl-9 pr-3 py-2 text-sm text-stone-800 dark:text-stone-200" />
          </div>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 dark:bg-stone-950 text-stone-600 dark:text-stone-400 text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 dark:divide-stone-700">
            {filteredUsers.map((u) => {
              const officer = officers.find(o => o.profile_id === u.id)
              return (
                <tr key={u.id} className="hover:bg-stone-50 dark:hover:bg-stone-800">
                  <td className="px-4 py-3">
                    {editingName === u.id ? (
                      <div className="flex items-center gap-1">
                        <input ref={editRef} type="text" value={editValue} onChange={e => setEditValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') updateDisplayName(u.id, editValue); if (e.key === 'Escape') setEditingName(null) }} className="w-full rounded border border-stone-300 dark:border-stone-600 px-2 py-1 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600" />
                        <button onClick={() => updateDisplayName(u.id, editValue)} className="p-1 rounded text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"><Check className="h-3.5 w-3.5" /></button>
                      </div>
                    ) : (
                      <button onClick={() => { setEditingName(u.id); setEditValue(u.display_name || '') }} className="flex items-center gap-1.5 text-stone-800 dark:text-stone-200 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors group">
                        <span>{u.display_name}</span>
                        <PencilLine className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-stone-400 dark:text-stone-500" />
                      </button>
                    )}
                    {officer && <span className="ml-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 rounded-full px-2 py-0.5">{officer.title}</span>}
                  </td>
                  <td className="px-4 py-3 text-stone-500 dark:text-stone-400 text-xs">{u.email || <span className="italic text-stone-300 dark:text-stone-600">No email</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" onClick={() => sendReset(u.email)} disabled={sendingReset === u.email || !u.email}>
                        <Mail className="h-3 w-3 mr-1" />{sendingReset === u.email ? 'Sending...' : 'Reset'}
                      </Button>
                      {!officer && !u.is_admin && (
                        <button onClick={() => setConfirmRemove(u)} className="p-1.5 rounded text-stone-400 dark:text-stone-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirmRemoveOfficer}
        title="Remove director?"
        message={`Remove ${confirmRemoveOfficer?.profile?.display_name || 'this director'} from the board?`}
        onConfirm={() => { if (confirmRemoveOfficer) removeOfficer(confirmRemoveOfficer); setConfirmRemoveOfficer(null) }}
        onCancel={() => setConfirmRemoveOfficer(null)}
      />
      <ConfirmDialog
        open={!!confirmRemove}
        title="Remove user?"
        message={`This will permanently delete ${confirmRemove?.display_name || 'this user'}'s profile and all their data.`}
        onConfirm={async () => {
          if (!confirmRemove) return
          try {
            await callAdmin('deleteUser', { user_id: confirmRemove.id })
            toast.info('User removed')
            setConfirmRemove(null)
            fetchAll()
          } catch (err) {
            toast.error(err.message)
            setConfirmRemove(null)
          }
        }}
        onCancel={() => setConfirmRemove(null)}
      />
    </div>
  )
}
