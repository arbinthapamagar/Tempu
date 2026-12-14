import { api } from './client'

export const subscriptionsApi = {
  list: (params) => api.get('/admin/subscriptions', { params }),
  get: (id) => api.get(`/admin/subscriptions/${id}`),
  updateStatus: (id, status) => api.patch(`/admin/subscriptions/${id}/status`, { status }),
  assignDriver: (id, driverId, backupDriverIds = []) => api.patch(`/admin/subscriptions/${id}/assign-driver`, { driverId, backupDriverIds }),
  // date is optional: with it, standby drivers come first and clashes are for that day.
  getDriverMatches: (id, date) => api.get(`/admin/subscriptions/${id}/driver-matches`, { params: date ? { date } : undefined }),
  setDayCover: (id, date, driverId) => api.patch(`/admin/subscriptions/${id}/day-cover`, { date, driverId }),
  markDriverOff: (body) => api.post('/admin/subscriptions/driver-off', body),

  // Daily standby roster
  getStandby: (date) => api.get('/admin/subscriptions/standby', { params: { date } }),
  buildStandby: (date) => api.post('/admin/subscriptions/standby/build', { date }),
  replaceStandby: (dutyId) => api.post(`/admin/subscriptions/standby/${dutyId}/replace`),
  saveStandbySettings: (body) => api.put('/admin/subscriptions/standby/settings', body),
}
