import { defineStore } from 'pinia'
import api from '../services/api'
import { getDefaultRouteForRole, hasRoleAccess } from '../utils/rbac'

function readStoredUser() {
  try {
    const raw = localStorage.getItem('user')
    return raw ? JSON.parse(raw) : null
  } catch {
    localStorage.removeItem('user')
    return null
  }
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: readStoredUser()
  }),
  getters: {
    isAuthenticated: (state) => !!state.user,
    userRole: (state) => state.user?.nama_role || '',
    userRoleId: (state) => state.user?.id_role || 0,
    defaultRoute: (state) => getDefaultRouteForRole(state.user?.nama_role || ''),
  },
  actions: {
    canAccess(allowedRoles) {
      return hasRoleAccess(this.userRole, allowedRoles)
    },
    async login(username, password) {
      const response = await api.post('/auth/login', { username, password })
      this.user = response.data.user
      localStorage.setItem('user', JSON.stringify(this.user))
      return response.data
    },
    async logout() {
      try {
        await api.post('/auth/logout')
      } catch (error) {
        console.error('Logout API failed:', error)
      } finally {
        this.user = null
        localStorage.removeItem('user')
      }
    }
  }
})
