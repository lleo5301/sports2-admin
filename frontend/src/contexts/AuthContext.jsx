import { createContext, useContext, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from 'react-query'
import toast from 'react-hot-toast'

import { authAPI } from '../services/api'

const AuthContext = createContext({})

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem('admin_token'))
  const queryClient = useQueryClient()

  // Query to get current user
  const { data: user, isLoading: loading, error } = useQuery(
    'auth/me',
    authAPI.getProfile,
    {
      enabled: !!token,
      retry: false,
      onError: (error) => {
        if (error.response?.status === 401) {
          logout()
        }
      }
    }
  )

  // Set up axios interceptor for token
  useEffect(() => {
    if (token) {
      authAPI.setAuthToken(token)
    } else {
      authAPI.clearAuthToken()
    }
  }, [token])

  const login = async (credentials) => {
    try {
      const response = await authAPI.login(credentials)
      const { data } = response
      
      setToken(data.token)
      localStorage.setItem('admin_token', data.token)
      authAPI.setAuthToken(data.token)
      
      // Invalidate and refetch user data
      queryClient.invalidateQueries('auth/me')
      
      toast.success('Login successful!')
      return { success: true, data }
    } catch (error) {
      const message = error.response?.data?.error || 'Login failed'
      toast.error(message)
      return { success: false, error: message }
    }
  }

  const logout = () => {
    setToken(null)
    localStorage.removeItem('admin_token')
    authAPI.clearAuthToken()
    queryClient.clear()
    toast.success('Logged out successfully')
  }

  const setup2FA = async () => {
    try {
      const response = await authAPI.setup2FA()
      return { success: true, data: response.data }
    } catch (error) {
      const message = error.response?.data?.error || 'Failed to setup 2FA'
      toast.error(message)
      return { success: false, error: message }
    }
  }

  const verify2FA = async (token) => {
    try {
      const response = await authAPI.verify2FA(token)
      toast.success('Two-factor authentication enabled!')
      queryClient.invalidateQueries('auth/me')
      return { success: true, data: response.data }
    } catch (error) {
      const message = error.response?.data?.error || 'Failed to verify 2FA'
      toast.error(message)
      return { success: false, error: message }
    }
  }

  const disable2FA = async (password) => {
    try {
      const response = await authAPI.disable2FA(password)
      toast.success('Two-factor authentication disabled!')
      queryClient.invalidateQueries('auth/me')
      return { success: true, data: response.data }
    } catch (error) {
      const message = error.response?.data?.error || 'Failed to disable 2FA'
      toast.error(message)
      return { success: false, error: message }
    }
  }

  const value = {
    user: user?.data,
    loading: loading && !!token,
    token,
    login,
    logout,
    setup2FA,
    verify2FA,
    disable2FA,
    isAuthenticated: !!user?.data,
    hasRole: (role) => {
      if (!user?.data) return false
      if (user.data.role === 'super_admin') return true
      return user.data.role === role
    },
    hasPermission: (permission) => {
      if (!user?.data) return false
      if (user.data.role === 'super_admin') return true
      return user.data.permissions?.includes(permission) || false
    }
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
