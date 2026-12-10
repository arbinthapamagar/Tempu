import { api } from './client';

export const tripApi = {
  create: (data) => api.post('/trips', data),
  getById: (id) => api.get(`/trips/${id}`),
  cancel: (id, reason) => api.put(`/trips/${id}/cancel`, { reason }),
  // source 'auto' = the driver app started the trip from location (see tasks/tripWatchTask.js)
  updateStatus: (id, status, source) =>
    api.put(`/trips/${id}/status`, source ? { status, source } : { status }),
  markArrived: (id) => api.put(`/trips/${id}/arrived`),
  // Driver backs out of an accepted ride (counts toward the 30-min block).
  driverCancel: (id, reason) => api.put(`/trips/${id}/driver-cancel`, { reason }),
  getNearbyDrivers: (params) => {
    const qs = new URLSearchParams(params).toString();
    return api.get(`/trips/nearby-drivers?${qs}`);
  },
};

export const bidApi = {
  getForTrip: (tripId) => api.get(`/bids/trip/${tripId}`),
  accept: (bidId) => api.put(`/bids/${bidId}/accept`),
  reject: (bidId) => api.put(`/bids/${bidId}/reject`),
  // Driver side
  create: ({ tripId, amount, message }) =>
    api.post('/bids', { tripId, amount, message }),
  getMyBids: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api.get(`/bids/my-bids${qs ? `?${qs}` : ''}`);
  },
};
