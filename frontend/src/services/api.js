import axios from 'axios'

// Create axios instance
const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

// Request interceptor
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('admin_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// Response interceptor
api.interceptors.response.use(
  (response) => {
    return response
  },
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('admin_token')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

// Auth API
export const authAPI = {
  login: (credentials) => api.post('/admin/auth/login', credentials),
  getProfile: () => api.get('/admin/auth/me'),
  setup2FA: () => api.post('/admin/auth/setup-2fa'),
  verify2FA: (token) => api.post('/admin/auth/verify-2fa', { token }),
  disable2FA: (password) => api.post('/admin/auth/disable-2fa', { password }),
  register: (userData) => api.post('/admin/auth/register', userData),
  
  setAuthToken: (token) => {
    api.defaults.headers.common['Authorization'] = `Bearer ${token}`
  },
  
  clearAuthToken: () => {
    delete api.defaults.headers.common['Authorization']
  }
}

// Deployments API
export const deploymentsAPI = {
  getAll: (params) => api.get('/admin/deployments', { params }),
  getById: (id) => api.get(`/admin/deployments/${id}`),
  create: (data) => api.post('/admin/deployments', data),
  update: (id, data) => api.put(`/admin/deployments/${id}`, data),
  delete: (id) => api.delete(`/admin/deployments/${id}`),
  getHealth: (id) => api.get(`/admin/deployments/${id}/health`),
  getStats: () => api.get('/admin/deployments/stats/overview')
}

// Service Requests API
export const serviceRequestsAPI = {
  getAll: (params) => api.get('/admin/service-requests', { params }),
  getById: (id) => api.get(`/admin/service-requests/${id}`),
  create: (data) => api.post('/admin/service-requests', data),
  update: (id, data) => api.put(`/admin/service-requests/${id}`, data),
  assign: (id, adminId) => api.post(`/admin/service-requests/${id}/assign`, { admin_id: adminId }),
  resolve: (id, resolution) => api.post(`/admin/service-requests/${id}/resolve`, { resolution }),
  getStats: () => api.get('/admin/service-requests/stats/overview')
}

// Users API
export const usersAPI = {
  getAll: (params) => api.get('/admin/users', { params }),
  getByDeployment: (deploymentId, params) => api.get(`/admin/users/${deploymentId}`, { params }),
  sync: (deploymentId) => api.post(`/admin/users/sync/${deploymentId}`),
  syncAll: () => api.post('/admin/users/sync-all'),
  getStats: () => api.get('/admin/users/stats/overview')
}

// Admin Users API
export const adminUsersAPI = {
  getAll: (params) => api.get('/admin/admin-users', { params }),
  getById: (id) => api.get(`/admin/admin-users/${id}`),
  create: (data) => api.post('/admin/admin-users', data),
  update: (id, data) => api.put(`/admin/admin-users/${id}`, data),
  delete: (id) => api.delete(`/admin/admin-users/${id}`)
}

export default api
